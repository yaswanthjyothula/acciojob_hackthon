import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AskOptions } from "../../server/ai/llm.ts";

const OFFERED = [
  "models/gemini-3.5-flash",
  "models/gemini-3.5-flash-lite",
  "models/gemini-3.1-flash-lite",
  "models/gemini-3.5-flash-image",
];

const QUESTION: AskOptions = { feature: "ask", lane: "now", system: "s", user: "u", timeoutMs: 1000 };
const said = (o: object) => Response.json({ choices: [{ message: { content: JSON.stringify(o) } }] });

/** Each test gets a client that remembers nothing about the last one. */
async function client(
  answer: (model: string) => Response | Promise<Response>,
  models = () => Response.json({ data: OFFERED.map((id) => ({ id })) }),
) {
  const asked: string[] = [];
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    if (url.endsWith("/models")) return models();
    const { model } = JSON.parse(String(init.body));
    asked.push(model);
    // A hanging model ends the way a real one does: the signal gives up on it.
    return Promise.race([
      answer(model),
      new Promise<never>((_, no) => init.signal!.addEventListener("abort", () => no(new Error("timed out")))),
    ]);
  });
  vi.resetModules();
  const { askJson } = await import("../../server/ai/llm.ts");
  return { askJson, asked };
}

describe("choosing a model", () => {
  beforeEach(() => {
    for (const k of ["GROQ_API_KEY", "AI_GATEWAY_API_KEY", "VERCEL_OIDC_TOKEN", "LLM_MODELS_NOW", "LLM_MODELS_LATER"])
      vi.stubEnv(k, "");
    vi.stubEnv("GEMINI_API_KEY", "a-test-key");
    vi.spyOn(console, "error").mockImplementation(() => {});
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("starts the two lanes on different models, so commentary can't use up the quota for questions", async () => {
    const { askJson, asked } = await client(() => said({ ok: 1 }));
    await askJson(QUESTION);
    await askJson({ ...QUESTION, lane: "later" });
    expect(asked).toEqual(["gemini-3.5-flash-lite", "gemini-3.1-flash-lite"]);
  });

  it("goes on to the next model when one is busy, and leaves the busy one alone for a while", async () => {
    const { askJson, asked } = await client((m) =>
      m === "gemini-3.5-flash-lite" ? new Response("busy", { status: 503 }) : said({ from: m }),
    );
    expect(await askJson(QUESTION)).toEqual({ from: "gemini-3.1-flash-lite" });
    expect(await askJson(QUESTION)).toEqual({ from: "gemini-3.1-flash-lite" });
    expect(asked).toEqual(["gemini-3.5-flash-lite", "gemini-3.1-flash-lite", "gemini-3.1-flash-lite"]);
  });

  it("leaves time for the next model when one hangs", async () => {
    const { askJson } = await client((m) =>
      m === "gemini-3.5-flash-lite" ? new Promise<never>(() => {}) : said({ from: m }),
    );
    const start = Date.now();
    expect(await askJson(QUESTION)).toEqual({ from: "gemini-3.1-flash-lite" });
    expect(Date.now() - start).toBeLessThan(1000);
  });

  it("asks a second model when the first is slow, and takes whichever answers first", async () => {
    const { askJson, asked } = await client((m) =>
      m === "gemini-3.5-flash-lite"
        ? new Promise((r) => setTimeout(() => r(said({ from: m })), 700))
        : new Promise<never>(() => {}),
    );
    expect(await askJson(QUESTION)).toEqual({ from: "gemini-3.5-flash-lite" }); // it was late, but not lost
    expect(asked.slice(0, 2)).toEqual(["gemini-3.5-flash-lite", "gemini-3.1-flash-lite"]);
  });

  it("waits as long as a spent quota says, and not a minute longer", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const spent = 'Quota exceeded, limit: 20. Please retry in 41m7.8s."';
    const { askJson, asked } = await client((m) =>
      m === "gemini-3.5-flash-lite" ? new Response(spent, { status: 429 }) : said({ from: m }),
    );
    await askJson(QUESTION);
    vi.advanceTimersByTime(41 * 60_000);
    await askJson(QUESTION);
    expect(asked.filter((m) => m === "gemini-3.5-flash-lite")).toHaveLength(1);
    vi.advanceTimersByTime(8_000);
    await askJson(QUESTION);
    expect(asked.filter((m) => m === "gemini-3.5-flash-lite")).toHaveLength(2);
    vi.useRealTimers();
  });

  it("stops at once when the key itself is refused", async () => {
    const { askJson, asked } = await client(() => new Response("no", { status: 401 }));
    expect(await askJson(QUESTION)).toBeNull();
    expect(await askJson(QUESTION)).toBeNull();
    expect(asked).toHaveLength(1);
  });

  it("answers null, never an error, when nothing works", async () => {
    const broken = await client(() => Response.json({ choices: [{ message: { content: "not json" } }] }));
    expect(await broken.askJson(QUESTION)).toBeNull();
    const offline = await client(
      () => said({}),
      () => {
        throw new Error("no network");
      },
    );
    expect(await offline.askJson(QUESTION)).toBeNull();
    expect(offline.asked).toHaveLength(0);
  });
});
