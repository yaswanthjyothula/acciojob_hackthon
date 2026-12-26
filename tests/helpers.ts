import type { PGlite } from "@electric-sql/pglite";
import type { AddressInfo } from "node:net";
import { WebSocket } from "ws";
import type { Llm } from "../server/ai/llm.ts";
import type { Db } from "../server/db.ts";
import { createServer } from "../server/index.ts";
import { openLocalDb } from "../server/local-db.ts";
import { LiteBus } from "../server/realtime/lite-bus.ts";

/** A real Postgres (compiled to WASM) with our real migrations. No mocks. */
export async function freshDb(seed = 0.42) {
  const { lite, db } = await openLocalDb();
  await lite.query("select setseed($1)", [seed]);
  return { lite, db };
}

export const bowl = async (db: Db, n = 1) => {
  const out: any[] = [];
  for (let i = 0; i < n; i++) out.push((await db.query("select krikbuzz.bowl('demo') as b"))[0]!.b);
  return out;
};

export const noLlm: Llm = async () => null;

export async function startServer(lite: PGlite, db: Db, llm: Llm = noLlm) {
  const bus = new LiteBus(lite, db);
  const s = createServer({ db, bus, llm });
  await new Promise<void>((r) => s.server.listen(0, "127.0.0.1", r));
  const { port } = s.server.address() as AddressInfo;
  return { ...s, bus, url: `http://127.0.0.1:${port}`, ws: `ws://127.0.0.1:${port}/ws`,
    close: async () => { await s.hub.stop(); s.server.closeAllConnections(); await new Promise((r) => s.server.close(r)); } };
}

export class Fan {
  events: any[] = [];
  ws: WebSocket;
  constructor(url: string) {
    this.ws = new WebSocket(url);
    this.ws.on("message", (d) => this.events.push(JSON.parse(String(d))));
  }
  get seqs(): number[] { return this.events.filter((e) => e.type === "ball").map((e) => e.seq); }
  until(test: (f: Fan) => boolean, ms = 5000) { return until(() => test(this), ms); }
  live() { return this.until((f) => f.events.some((e) => e.type === "live")); }
  close() { this.ws.close(); }
  /** Drops the connection like a lost network, and waits until it is really closed. */
  gone() { const done = new Promise((r) => this.ws.once("close", r)); this.ws.terminate(); return done; }
}

export async function until(test: () => boolean, ms = 5000) {
  const end = Date.now() + ms;
  while (!test()) {
    if (Date.now() > end) throw new Error("timed out waiting");
    await new Promise((r) => setTimeout(r, 10));
  }
}

export const range = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i);

/** A small HTTP client: returns status and body together. */
export const http = (base: string) => async (method: string, path: string, body?: unknown, token?: string) => {
  const res = await fetch(base + path, {
    method, headers: { ...(body !== undefined ? { "content-type": "application/json" } : {}), ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, headers: res.headers, body: (await res.json()) as any };
};

export { LiteBus };
