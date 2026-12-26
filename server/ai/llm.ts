/**
 * A tiny client for any OpenAI-compatible chat API. Each provider offers several models. They are
 * tried best first, and one that is busy, retired or out of quota is rested, so the next call goes
 * straight to a model that answers.
 */

/** "now" is work somebody is waiting for. "later" is steady background work, like commentary. */
export type Lane = "now" | "later";

interface Provider {
  name: string;
  base: string;
  key: () => string | undefined;
  /** Quotas are counted for each model, so the two lanes start on different ones and don't starve each other. */
  choose(names: string[]): Record<Lane, string[]>;
}

let gatewayToken: string | undefined;
/** On Vercel, each request carries a short-lived token that AI Gateway accepts. */
export const rememberGatewayToken = (token: string | undefined) => {
  if (token) gatewayToken = token;
};

const newest = (names: string[], like: RegExp) =>
  names.filter((n) => like.test(n)).sort((a, b) => b.localeCompare(a, "en", { numeric: true }));

const PROVIDERS: Provider[] = [
  {
    name: "groq",
    base: "https://api.groq.com/openai/v1",
    key: () => process.env.GROQ_API_KEY,
    choose(names) {
      const large = [...newest(names, /gpt-oss-120b/), ...newest(names, /llama-[\d.]+-70b/)];
      const small = [...newest(names, /gpt-oss-20b/), ...newest(names, /llama-[\d.]+-8b/)];
      return { now: [...large, ...small], later: [...small, ...large] };
    },
  },
  {
    name: "gemini",
    base: "https://generativelanguage.googleapis.com/v1beta/openai",
    key: () => process.env.GEMINI_API_KEY,
    choose(names) {
      const lite = newest(names, /^gemini-[\d.]+-flash-lite$/).slice(0, 2);
      const full = newest(names, /^gemini-[\d.]+-flash$/).slice(0, 1);
      return { now: [...lite, ...full], later: [...lite.toReversed(), ...full] };
    },
  },
  {
    name: "gateway",
    base: "https://ai-gateway.vercel.sh/v1",
    key: () => process.env.AI_GATEWAY_API_KEY ?? gatewayToken ?? process.env.VERCEL_OIDC_TOKEN,
    choose(names) {
      const lite = newest(names, /^google\/gemini-[\d.]+-flash-lite$/).slice(0, 2);
      const open = newest(names, /^openai\/gpt-oss-(120|20)b$/);
      return { now: [...lite, ...open], later: [...lite.toReversed(), ...open] };
    },
  },
];

const SECOND = 1000;
const MINUTE = 60 * SECOND;
/** When a model, or a whole provider, may be tried again. */
const rests = new Map<string, number>();
const resting = (id: string) => (rests.get(id) ?? 0) > Date.now();
const rest = (id: string, ms: number) => rests.set(id, Date.now() + ms);

const lists = new Map<string, Promise<Record<Lane, string[]>>>();
/** What the provider serves today, best first, so a retired model id can't break the app. */
function modelsOf(p: Provider, lane: Lane, key: string): Promise<string[]> {
  const fixed = process.env[`LLM_MODELS_${lane.toUpperCase()}`];
  if (fixed) return Promise.resolve(fixed.split(",").map((m) => m.trim()));
  let list = lists.get(p.name);
  if (!list) {
    list = (async () => {
      const res = await fetch(`${p.base}/models`, {
        headers: { authorization: `Bearer ${key}` },
        signal: AbortSignal.timeout(4 * SECOND),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status} for the list of models`);
      return p.choose(((await res.json()) as any).data.map((m: any) => String(m.id).replace(/^models\//, "")));
    })();
    list.catch(() => lists.delete(p.name));
    lists.set(p.name, list);
  }
  return list.then((l) => l[lane]);
}

export const providersReady = () => PROVIDERS.filter((p) => p.key()).map((p) => p.name);

export type Feature = "commentary" | "ask" | "moderation" | "summary";
export interface AskOptions {
  feature: Feature;
  lane: Lane;
  system: string;
  user: string;
  maxTokens?: number;
  timeoutMs?: number;
}
export type Llm = (o: AskOptions) => Promise<any | null>;

class Refused extends Error {
  constructor(
    public status: number,
    public waitMs: number,
    text: string,
  ) {
    super(`HTTP ${status} ${text}`);
  }
}

/** How long to leave a model alone after it failed. */
function restFor(err: unknown): number {
  if (!(err instanceof Refused)) return err instanceof SyntaxError ? 0 : 2 * MINUTE; // it hung, or the network did
  if (err.status === 429) return Math.min(Math.max(err.waitMs, 20 * SECOND), 15 * MINUTE);
  return err.status >= 500 ? MINUTE : 6 * 60 * MINUTE; // busy, or it no longer exists
}

async function callModel(
  p: Provider,
  key: string,
  model: string,
  { system, user, maxTokens = 700 }: AskOptions,
  patience: number,
) {
  const res = await fetch(`${p.base}/chat/completions`, {
    method: "POST",
    headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
    signal: AbortSignal.timeout(patience),
    body: JSON.stringify({
      model,
      max_tokens: maxTokens,
      temperature: 0.7,
      ...(model.includes("gpt-oss") ? { reasoning_effort: "low" } : {}),
      response_format: { type: "json_object" },
      messages: [
        { role: "system", content: system },
        { role: "user", content: user },
      ],
    }),
  });
  if (!res.ok)
    throw new Refused(
      res.status,
      (Number(res.headers.get("retry-after")) || 60) * SECOND,
      (await res.text()).slice(0, 160),
    );
  const text: string = ((await res.json()) as any).choices?.[0]?.message?.content ?? "";
  return JSON.parse(text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1));
}

/** Returns parsed JSON, or null if no model could answer in time. Never throws. */
export const askJson: Llm = async (o) => {
  const deadline = Date.now() + (o.timeoutMs ?? 4 * SECOND);
  const ready = PROVIDERS.filter((p) => p.key() && !resting(p.name));
  for (const p of ready) {
    const key = p.key()!;
    let models: string[] = [];
    try {
      models = (await modelsOf(p, o.lane, key)).filter((m) => !resting(`${p.name}/${m}`));
    } catch (err: any) {
      rest(p.name, MINUTE);
      console.error(`AI provider ${p.name}:`, err.message);
    }
    for (const model of models) {
      const left = deadline - Date.now();
      if (left < 250) return null;
      // A model that hangs must leave time for the next one to answer.
      const last = model === models.at(-1) && p === ready.at(-1);
      try {
        return await callModel(p, key, model, o, last ? left : Math.round(left * 0.6));
      } catch (err: any) {
        console.error(`AI model ${p.name}/${model}:`, err.message);
        rest(`${p.name}/${model}`, restFor(err));
        // The key itself was refused, so no other model of theirs will answer either.
        if (err.status === 401 || err.status === 403) {
          rest(p.name, 10 * MINUTE);
          break;
        }
      }
    }
  }
  return null;
};
