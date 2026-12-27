import { afterEach, beforeEach, expect, it, vi } from "vitest";

/** Stands in for the browser's socket. The test plays the server. */
class FakeSocket {
  static readonly OPEN = 1;
  static all: FakeSocket[] = [];
  readyState = FakeSocket.OPEN;
  sent: string[] = [];
  onmessage?: (m: { data: string }) => void;
  onclose?: () => void;
  constructor(public url: string) {
    FakeSocket.all.push(this);
  }
  send(text: string) {
    this.sent.push(text);
  }
  close() {
    this.readyState = 3;
  }
  says(event: object) {
    this.onmessage!({ data: JSON.stringify(event) });
  }
  get since() {
    return Number(new URL(this.url).searchParams.get("since"));
  }
}

const team = { id: "hyd", name: "Hyderabad", short: "HYM", colour: "#0f8b8d" };
const match = { id: "demo", seq: 100, fixture: 1, innings: 1, overs: 20, mode: "auto", batting: team, bowling: team };
const ball = (seq: number) => ({
  type: "ball",
  seq,
  fixture: 1,
  innings: 1,
  over: 3,
  score: { runs: seq, wickets: 0 },
});

let feed: { subscribe(fn: () => void): () => void; get(): any };
let leave: () => void;
beforeEach(async () => {
  vi.useFakeTimers();
  FakeSocket.all = [];
  const answers: Record<string, object> = { balls: { balls: [] }, chat: { messages: [] } };
  vi.stubGlobal("WebSocket", FakeSocket);
  vi.stubGlobal("fetch", async (path: string) => {
    const last = path.split("?")[0]!.split("/").at(-1)!;
    return { ok: true, status: 200, json: async () => answers[last] ?? { match, innings: [], squads: {} } };
  });
  vi.stubGlobal("location", { protocol: "https:", host: "krikbuzz.test" });
  vi.stubGlobal("localStorage", { getItem: () => null, setItem() {}, removeItem() {} });
  vi.stubGlobal("navigator", { onLine: true });
  vi.stubGlobal("addEventListener", () => {});
  vi.stubGlobal("removeEventListener", () => {});
  vi.stubGlobal("document", {
    hidden: false,
    addEventListener() {},
    removeEventListener() {},
    documentElement: { style: { setProperty() {} } },
  });
  const { LiveMatch } = await import("../../src/lib/live.ts");
  feed = new LiveMatch("demo");
  leave = feed.subscribe(() => {});
  await vi.advanceTimersByTimeAsync(0); // the first page load
  FakeSocket.all[0]!.says({ type: "live", seq: 100 });
});
afterEach(async () => {
  leave();
  await vi.advanceTimersByTimeAsync(2000);
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it("a dead connection is noticed in 7 seconds, and the next one asks for everything after the last ball", async () => {
  const [first] = FakeSocket.all;
  expect(first!.since).toBe(100);
  first!.says(ball(101));
  first!.says(ball(102));
  await vi.advanceTimersByTimeAsync(6900);
  expect(first!.sent).toEqual(['{"type":"ping"}']);
  expect(FakeSocket.all).toHaveLength(1);
  await vi.advanceTimersByTimeAsync(300);
  expect(FakeSocket.all).toHaveLength(2);
  expect(FakeSocket.all[1]!.since).toBe(102);
});

it("a quiet match is not a dead one: an answer to the ping keeps the connection", async () => {
  const [first] = FakeSocket.all;
  for (let i = 0; i < 5; i++) {
    await vi.advanceTimersByTimeAsync(4100);
    first!.says({ type: "pong" });
  }
  expect(first!.sent).toHaveLength(5);
  expect(FakeSocket.all).toHaveLength(1);
});

it("a gap in the numbers makes it ask again from the last good ball", async () => {
  FakeSocket.all[0]!.says(ball(101));
  FakeSocket.all[0]!.says(ball(103));
  expect(feed.get().seq).toBe(101);
  await vi.advanceTimersByTimeAsync(200);
  expect(FakeSocket.all[1]!.since).toBe(101);
});

it("a ball that arrives twice counts once", () => {
  FakeSocket.all[0]!.says(ball(101));
  FakeSocket.all[0]!.says(ball(101));
  expect(feed.get().seq).toBe(101);
  expect(feed.get().balls).toHaveLength(1);
});
