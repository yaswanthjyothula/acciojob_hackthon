/**
 * A tiny client for any OpenAI-compatible chat API. Providers are tried in order, and
 * one that fails or runs out of quota is rested, so a bad key never slows down a request.
 */
export type Size = "small" | "big";

interface Provider {
  name: string;
  base: string;
  key: () => string | undefined;
  prefer: Record<Size, RegExp[]>;
}

let gatewayToken: string | undefined;
/** On Vercel, each request carries a short-lived token that AI Gateway accepts. */
export const rememberGatewayToken = (token: string | undefined) => { if (token) gatewayToken = token; };

const PROVIDERS: Provider[] = [
  {
    name: "groq", base: "https://api.groq.com/openai/v1", key: () => process.env.GROQ_API_KEY,
    prefer: { small: [/gpt-oss-20b/, /llama-3\.1-8b/, /llama/], big: [/gpt-oss-120b/, /llama-3\.3-70b/, /llama/] },
  },
  {
    name: "gemini", base: "https://generativelanguage.googleapis.com/v1beta/openai", key: () => process.env.GEMINI_API_KEY,
    prefer: { small: [/gemini-[\d.]+-flash-lite$/, /flash-lite/, /flash/], big: [/gemini-[\d.]+-flash$/, /flash/] },
  },
  {
    name: "gateway", base: "https://ai-gateway.vercel.sh/v1",
    key: () => process.env.AI_GATEWAY_API_KEY ?? gatewayToken ?? process.env.VERCEL_OIDC_TOKEN,
    prefer: { small: [/google\/gemini-[\d.]+-flash-lite$/, /openai\/gpt-oss-20b$/], big: [/google\/gemini-[\d.]+-flash$/, /openai\/gpt-oss-120b$/] },
  },
];

const restUntil = new Map<string, number>();
const models = new Map<string, Promise<string>>();

/** Asks the provider what it serves, so a retired model id does not break the app. */
function modelFor(p: Provider, size: Size, key: string): Promise<string> {
  const fixed = process.env[`LLM_MODEL_${size.toUpperCase()}`];
  if (fixed) return Promise.resolve(fixed);
  const id = `${p.name}:${size}`;
  let found = models.get(id);
  if (!found) {
    found = (async () => {
      const res = await fetch(`${p.base}/models`, { headers: { authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(4000) });
      if (!res.ok) throw new Error(`model list: HTTP ${res.status}`);
      const names: string[] = ((await res.json()) as any).data.map((m: any) => String(m.id).replace(/^models\//, ""));
      for (const want of p.prefer[size]) {
        const hit = names.filter((n) => want.test(n)).sort((a, b) => b.localeCompare(a, "en", { numeric: true }))[0];
        if (hit) return hit;
      }
      throw new Error("no suitable model");
    })();
    found.catch(() => models.delete(id));
    models.set(id, found);
  }
  return found;
}

export const providersReady = () => PROVIDERS.filter((p) => p.key()).map((p) => p.name);

export type Feature = "commentary" | "ask" | "moderation" | "summary";
export interface AskOptions { feature: Feature; size?: Size; system: string; user: string; maxTokens?: number; timeoutMs?: number }
export type Llm = (o: AskOptions) => Promise<any | null>;

/** Returns parsed JSON, or null if no provider could answer in time. Never throws. */
export const askJson: Llm = async ({ size = "small", system, user, maxTokens = 700, timeoutMs = 4000 }) => {
  const deadline = Date.now() + timeoutMs;
  for (const p of PROVIDERS) {
    const key = p.key();
    const rest = `${p.name}:${size}`;
    const left = deadline - Date.now();
    if (!key || left < 200 || (restUntil.get(rest) ?? 0) > Date.now()) continue;
    try {
      const model = await modelFor(p, size, key);
      const res = await fetch(`${p.base}/chat/completions`, {
        method: "POST",
        headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
        signal: AbortSignal.timeout(Math.max(200, deadline - Date.now())),
        body: JSON.stringify({
          model, max_tokens: maxTokens, temperature: 0.7,
          ...(model.includes("gpt-oss") ? { reasoning_effort: "low" } : {}),
          response_format: { type: "json_object" },
          messages: [{ role: "system", content: system }, { role: "user", content: user }],
        }),
      });
      if (!res.ok) {
        const wait = Number(res.headers.get("retry-after")) || (res.status === 429 ? 60 : 120);
        restUntil.set(rest, Date.now() + Math.min(wait, 900) * 1000);
        throw new Error(`HTTP ${res.status} ${(await res.text()).slice(0, 160)}`);
      }
      const text: string = ((await res.json()) as any).choices?.[0]?.message?.content ?? "";
      return JSON.parse(text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1));
    } catch (err: any) {
      console.error(`AI provider ${p.name} failed:`, err.message);
    }
  }
  return null;
};
