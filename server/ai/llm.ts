import { reason } from "../core/errors.ts";

/**
 * A tiny client for any OpenAI-compatible chat API. Each provider offers several models. They are
 * tried best first. One that is busy, retired or out of quota is rested, so the next call goes straight
 * to a model that answers. One that is slow gets company: the next model is asked too, and the first
 * good answer wins.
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
      // The bigger ones allow a free key about 20 calls a day, so only questions may use them.
      const full = newest(names, /^gemini-[\d.]+-flash$/).slice(0, 2);
      return { now: [...lite, ...full], later: lite.toReversed() };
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
      const { data } = (await res.json()) as { data: { id: string }[] };
      return p.choose(data.map((m) => m.id.replace(/^models\//, "")));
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

/** What a model answered, as JSON. It could hold anything, so whoever asked checks every part before using it. */
export type Reply = Record<string, unknown>;
export type Llm = (o: AskOptions) => Promise<Reply | null>;

class Refused extends Error {
  constructor(
    public status: number,
    public waitMs: number,
    text: string,
  ) {
    super(`HTTP ${status} ${text}`);
  }
}

/** How long a refusal asks us to wait. Google writes it in the message, as in "Please retry in 3h42m7.8s". */
function waitFor(res: Response, text: string) {
  const [, h, m, s] = text.match(/retry in (?:(\d+)h)?(?:(\d+)m)?(?:([\d.]+)s)?/) ?? [];
  const said = (Number(h ?? 0) * 60 + Number(m ?? 0)) * MINUTE + Math.ceil(Number(s ?? 0) * SECOND);
  return said || Number(res.headers.get("retry-after")) * SECOND || MINUTE;
}

/** How long to leave a model alone after it failed. */
function restFor(err: unknown): number {
  if (!(err instanceof Refused)) return err instanceof SyntaxError ? 0 : 30 * SECOND; // it hung, or the network did
  if (err.status === 429) return Math.min(Math.max(err.waitMs, 5 * SECOND), 60 * MINUTE); // look again within the hour
  return err.status >= 500 ? 15 * SECOND : 6 * 60 * MINUTE; // busy for a moment, or it no longer exists
}

async function callModel(
  p: Provider,
  key: string,
  model: string,
  { system, user, maxTokens = 700 }: AskOptions,
  signal: AbortSignal,
) {
  const res = await fetch(`${p.base}/chat/completions`, {
    method: "POST",
    headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
    signal,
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
  if (!res.ok) {
    const text = await res.text();
    throw new Refused(res.status, waitFor(res, text), text.replace(/\s+/g, " ").slice(0, 160));
  }
  const { choices } = (await res.json()) as { choices?: { message?: { content?: string } }[] };
  const said = choices?.[0]?.message?.content ?? "";
  return JSON.parse(said.slice(said.indexOf("{"), said.lastIndexOf("}") + 1)) as Reply;
}

/** The models that may be asked right now, best first. */
async function* candidates(lane: Lane) {
  for (const p of PROVIDERS) {
    const key = p.key();
    if (!key || resting(p.name)) continue;
    let models: string[] = [];
    try {
      models = await modelsOf(p, lane, key);
    } catch (err) {
      rest(p.name, MINUTE);
      console.error(`AI provider ${p.name}:`, reason(err));
    }
    for (const model of models)
      if (!resting(p.name) && !resting(`${p.name}/${model}`)) yield { p, key, model, id: `${p.name}/${model}` };
  }
}

const SLOW = Symbol("slow");
/** Returns parsed JSON, or null if no model could answer in time. Never throws. */
export const askJson: Llm = async (o) => {
  const deadline = Date.now() + (o.timeoutMs ?? 4 * SECOND);
  const answered = new AbortController(); // stops the slower ones
  const asked: Promise<Reply>[] = [];
  const answer = () => Promise.any(asked).catch(() => undefined); // undefined when every one of them failed
  for await (const { p, key, model, id } of candidates(o.lane)) {
    const left = deadline - Date.now();
    if (left < 250) break;
    const signal = AbortSignal.any([answered.signal, AbortSignal.timeout(left)]);
    asked.push(
      callModel(p, key, model, o, signal).catch((err) => {
        if (!answered.signal.aborted) {
          console.error(`AI model ${id}:`, err.message);
          rest(id, restFor(err));
          // The key itself was refused, so no other model of theirs will answer either.
          if (err.status === 401 || err.status === 403) rest(p.name, 10 * MINUTE);
        }
        throw err;
      }),
    );
    // Most answers take about a second. After a head start, ask the next model as well.
    const headStart = Math.min(3 * SECOND, Math.round(left * 0.5));
    let timer: NodeJS.Timeout | undefined;
    const got = await Promise.race([
      answer(),
      new Promise<typeof SLOW>((r) => (timer = setTimeout(r, headStart, SLOW))),
    ]);
    clearTimeout(timer);
    if (got === SLOW) rest(id, 30 * SECOND);
    else if (got !== undefined) {
      answered.abort();
      return got;
    }
  }
  const got = asked.length ? await answer() : undefined;
  answered.abort();
  return got ?? null;
};
