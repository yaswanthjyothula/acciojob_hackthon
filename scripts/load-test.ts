/**
 * npm run load -- https://your-app.vercel.app [fans] [seconds]
 * 50 fans connect. Halfway through, 10 of them drop off and come back later.
 * Checks the three promises: within one second, in order, nothing missing.
 */
import { WebSocket } from "ws";

const base = (process.argv[2] ?? "http://localhost:8787").replace(/\/$/, "");
const FANS = Number(process.argv[3]) || 50;
const SECONDS = Number(process.argv[4]) || 40;
const ws = base.replace(/^http/, "ws");
const seen = new Map<number, number[]>(); // seq -> arrival time at each fan
const late: number[] = [];

class Fan {
  seqs: number[] = [];
  replayed = 0;
  private live = false;
  private sock?: WebSocket;
  async open(since?: number) {
    this.live = false;
    const s = (this.sock = new WebSocket(`${ws}/ws?matchId=demo${since === undefined ? "" : `&since=${since}`}`));
    s.on("message", (d) => {
      const e = JSON.parse(String(d));
      if (e.type === "live") this.live = true;
      if (e.type !== "ball") return;
      this.seqs.push(e.seq);
      if (!this.live) return void this.replayed++;
      seen.set(e.seq, [...(seen.get(e.seq) ?? []), Date.now()]);
      late.push(Date.now() - skew - Date.parse(e.bowledAt));
    });
    await new Promise<void>((ok, no) => {
      s.on("open", () => ok());
      s.on("error", no);
    });
  }
  drop() {
    this.sock?.terminate();
  }
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const pct = (xs: number[], p: number) =>
  [...xs].sort((a, b) => a - b)[Math.min(xs.length - 1, Math.floor(xs.length * p))] ?? 0;

// Compare clocks with the server first, or a wrong clock here would look like slow delivery there.
let skew = 0;
let bestTrip = Infinity;
for (let i = 0; i < 5; i++) {
  const t = Date.now();
  const { savedAt } = (await (await fetch(`${base}/api/matches/demo`)).json()) as any;
  const trip = Date.now() - t;
  if (trip < bestTrip) {
    bestTrip = trip;
    skew = Date.now() - trip / 4 - Date.parse(savedAt);
  }
}

const fans = Array.from({ length: FANS }, () => new Fan());
const t0 = Date.now();
// A crowd arrives in waves. All at the same instant would test the listen queue, not the app.
for (let i = 0; i < FANS; i += 100) await Promise.all(fans.slice(i, i + 100).map((f) => f.open()));
console.log(`${FANS} fans connected to ${base} in ${Date.now() - t0} ms`);
await wait((SECONDS * 1000) / 2);
const dropped = fans.slice(0, Math.min(10, FANS));
dropped.forEach((f) => f.drop());
await wait((SECONDS * 1000) / 4);
await Promise.all(dropped.map((f) => f.open(f.seqs.at(-1))));
await wait((SECONDS * 1000) / 4);
fans.forEach((f) => f.drop());

const broken = fans.filter((f) => f.seqs.some((s, i) => i > 0 && s !== f.seqs[i - 1]! + 1));
const spread = [...seen.values()].filter((t) => t.length > 1).map((t) => Math.max(...t) - Math.min(...t));
const heard = fans.map((f) => f.seqs.length);
console.log(`Balls per fan: ${Math.min(...heard)} to ${Math.max(...heard)}`);
const [median, most, worst] = [pct(late, 0.5), pct(late, 0.95), Math.max(...late)].map(Math.round);
console.log(`Bowled to received: median ${median} ms, 95% ${most} ms, worst ${worst} ms`);
console.log(`First fan to last fan: worst ${Math.max(0, ...spread)} ms`);
const replays = dropped.map((f) => f.replayed);
console.log(`Reconnected fans replayed ${Math.min(...replays)} to ${Math.max(...replays)} missed balls each`);

const ok = !broken.length && Math.min(...heard) > 0 && pct(late, 0.99) < 1000 && dropped.every((f) => f.replayed > 0);
console.log(
  ok ? "PASS: in order, nothing missing, within a second" : `FAIL: ${broken.length} fans saw a gap or a repeat`,
);
process.exit(ok ? 0 : 1);
