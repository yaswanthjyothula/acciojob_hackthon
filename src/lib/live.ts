import { useSyncExternalStore } from "react";
import { applyBall } from "../../shared/apply.ts";
import type { Ball, ChatMessage, InningsCard, MatchInfo, ServerEvent, Snapshot, Summary } from "../../shared/types.ts";
import { api, ApiError } from "./api.ts";

export type Status = "loading" | "live" | "reconnecting" | "offline" | "missing";
export interface LiveState {
  status: Status;
  match: MatchInfo | null;
  innings: InningsCard[];
  /** Every ball of the match being played, oldest first. */
  balls: Ball[];
  latest: Ball | null;
  fans: number;
  chat: ChatMessage[];
  overs: { fixture: number; innings: number; over: number; runs: number; bucket: string } | null;
  summary: { innings: number; fixture: number; summary: Summary } | null;
  /** How many missed balls the last reconnect brought back. */
  caughtUp: { count: number; at: number } | null;
  savedAt: string | null;
}

const EMPTY: LiveState = { status: "loading", match: null, innings: [], balls: [], latest: null, fans: 0, chat: [], overs: null, summary: null, caughtUp: null, savedAt: null };
const HIDDEN_LIMIT = 120_000;

/**
 * One live match in the browser. It remembers the last seq it has seen. Whenever the socket
 * drops, for any reason, it reconnects with ?since=<that seq> and the server sends the rest.
 */
export class LiveMatch {
  state = EMPTY;
  private watchers = new Set<() => void>();
  private ws?: WebSocket;
  private seq = 0;
  private tries = 0;
  private timer?: ReturnType<typeof setTimeout>;
  private slow?: ReturnType<typeof setTimeout>;
  private quiet?: ReturnType<typeof setTimeout>;
  private hiddenTimer?: ReturnType<typeof setTimeout>;
  private running = false;
  private replaying = 0;
  private refreshing = false;

  constructor(private id: string) {}

  subscribe = (fn: () => void) => {
    this.watchers.add(fn);
    if (!this.running) this.start();
    return () => {
      this.watchers.delete(fn);
      setTimeout(() => !this.watchers.size && this.stop(), 1000); // React may resubscribe at once
    };
  };
  get = () => this.state;
  private set(patch: Partial<LiveState>) {
    this.state = { ...this.state, ...patch };
    this.watchers.forEach((fn) => fn());
  }

  private start() {
    this.running = true;
    document.addEventListener("visibilitychange", this.onVisibility);
    addEventListener("online", this.reconnectNow);
    addEventListener("offline", this.onOffline);
    void this.load();
  }
  private stop() {
    this.running = false;
    document.removeEventListener("visibilitychange", this.onVisibility);
    removeEventListener("online", this.reconnectNow);
    removeEventListener("offline", this.onOffline);
    [this.timer, this.slow, this.quiet, this.hiddenTimer].forEach(clearTimeout);
    this.ws?.close();
    this.ws = undefined;
  }

  // A forgotten background tab costs everyone money. It gets every ball back when it returns.
  private onVisibility = () => {
    clearTimeout(this.hiddenTimer);
    if (document.hidden) this.hiddenTimer = setTimeout(() => { clearTimeout(this.timer); this.ws?.close(); }, HIDDEN_LIMIT);
    else this.reconnectNow();
  };
  reconnectNow = () => {
    if (!this.running || (this.ws && this.ws.readyState <= WebSocket.OPEN)) return;
    clearTimeout(this.timer);
    this.tries = 0;
    if (this.seq) this.connect(); else void this.load();
  };

  private saveKey = () => `krikbuzz.saved.${this.id}`;
  private save() {
    const { match, innings, balls } = this.state;
    if (!match) return;
    const copy: Snapshot = { match, innings, balls: balls.slice(-60), savedAt: new Date().toISOString() };
    try { localStorage.setItem(this.saveKey(), JSON.stringify(copy)); } catch { /* full or private: no offline copy */ }
  }
  private showSaved() {
    if (this.state.match) return this.set({ status: "offline" });
    try {
      const s: Snapshot | null = JSON.parse(localStorage.getItem(this.saveKey()) ?? "null");
      if (s) return this.set({ status: "offline", match: s.match, innings: s.innings, balls: s.balls, latest: s.balls.at(-1) ?? null, savedAt: s.savedAt });
    } catch { /* fall through */ }
    this.set({ status: "offline" });
  }

  private async load() {
    try {
      const [snap, all, chat] = await Promise.all([
        api<Snapshot>("GET", `/matches/${this.id}`),
        api<{ balls: Ball[] }>("GET", `/matches/${this.id}/balls?since=0`),
        api<{ messages: ChatMessage[] }>("GET", `/matches/${this.id}/chat`),
      ]);
      const balls = (all.balls.length ? all.balls : snap.balls).filter((b) => b.seq <= snap.match.seq);
      this.seq = snap.match.seq;
      this.tries = 0;
      this.set({ status: "live", match: snap.match, innings: snap.innings, balls, latest: balls.at(-1) ?? null, chat: chat.messages, savedAt: null });
      this.save();
      this.connect();
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) return this.set({ status: "missing" });
      if (!this.running) return;
      this.showSaved();
      this.timer = setTimeout(() => void this.load(), Math.min(15_000, 1000 * 2 ** this.tries++));
    }
  }

  private connect() {
    if (!this.running) return;
    clearTimeout(this.timer);
    this.ws?.close();
    const ws = new WebSocket(`${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/ws?matchId=${this.id}&since=${this.seq}`);
    this.ws = ws;
    ws.onmessage = (m) => { if (this.ws === ws) this.receive(JSON.parse(m.data)); };
    ws.onclose = () => this.lost(ws);
    this.listen(ws);
  }

  /** Lets go of a socket and plans the next one, without waiting for a dead network to confirm the close. */
  private lost(ws: WebSocket | undefined) {
    if (!ws || this.ws !== ws) return;
    this.ws = undefined;
    ws.close();
    clearTimeout(this.quiet);
    if (!this.running || document.hidden) return;
    // Planned reconnects take a few hundred milliseconds. Only mention the slow ones.
    this.slow ??= setTimeout(() => this.set({ status: navigator.onLine ? "reconnecting" : "offline", savedAt: new Date().toISOString() }), navigator.onLine ? 2500 : 0);
    const wait = this.tries++ ? Math.min(10_000, 500 * 2 ** this.tries) * (0.5 + Math.random() / 2) : 100;
    this.timer = setTimeout(() => this.connect(), wait);
  }
  private onOffline = () => this.lost(this.ws);

  /** A dead network can leave a socket "open" for minutes. With a ball every 2.5 s, silence means it is gone. */
  private listen(ws: WebSocket) {
    clearTimeout(this.quiet);
    this.quiet = setTimeout(() => this.lost(ws), 12_000);
  }

  private receive(e: ServerEvent) {
    if (this.ws) this.listen(this.ws);
    switch (e.type) {
      case "hello": this.replaying = this.seq ? e.replaying : 0; break;
      case "live":
        this.tries = 0;
        clearTimeout(this.slow);
        this.slow = undefined;
        this.set({ status: "live", savedAt: null, ...(this.replaying > 1 ? { caughtUp: { count: this.replaying, at: Date.now() } } : {}) });
        this.replaying = 0;
        break;
      case "ball": this.onBall(e); break;
      case "commentary": {
        const lines = new Map(e.items.map((i) => [i.seq, i.text]));
        const write = (b: Ball): Ball => (lines.has(b.seq) ? { ...b, commentary: lines.get(b.seq)!, commentarySource: "ai" } : b);
        this.set({ balls: this.state.balls.map(write), latest: this.state.latest && write(this.state.latest) });
        break;
      }
      case "chat":
        if (!this.state.chat.some((m) => m.id === e.message.id)) this.set({ chat: [...this.state.chat, e.message].slice(-100) });
        break;
      case "presence": this.set({ fans: e.fans }); break;
      case "over": this.set({ overs: e }); this.save(); break;
      case "innings": this.save(); break;
      case "summary":
        this.set({ summary: e, innings: this.state.innings.map((c) => (c.innings === e.innings && this.state.match?.fixture === e.fixture ? { ...c, summary: e.summary } : c)) });
        break;
    }
  }

  private onBall(b: Ball) {
    if (b.seq <= this.seq) return;
    if (this.seq && b.seq !== this.seq + 1 && this.state.match?.fixture === b.fixture) return this.lost(this.ws); // a gap: ask again from the last good ball
    this.seq = b.seq;
    const { match } = this.state;
    if (!match) return;
    const same = match.fixture === b.fixture;
    const cards = same ? applyBall(this.state.innings, b) : null;
    const over = b.over + 1; // the over in progress is already locked
    const nextOver = b.inningsDone ? { innings: b.innings === 1 ? 2 : 1, over: 1 } : over <= match.overs ? { innings: b.innings, over } : null;
    this.set({
      latest: b,
      balls: same ? [...this.state.balls, b] : [b],
      match: { ...match, fixture: b.fixture, seq: b.seq, innings: b.innings, score: b.score, nextOver, result: null },
      ...(cards ? { innings: cards } : {}),
    });
    if (!cards) void this.refresh();
  }

  /** A new innings or a new match: fetch the teams, then add any balls that arrived meanwhile. */
  private async refresh() {
    if (this.refreshing) return;
    this.refreshing = true;
    try {
      const snap = await api<Snapshot>("GET", `/matches/${this.id}`);
      let cards: InningsCard[] | null = snap.innings;
      let last = snap.match;
      for (const b of this.state.balls) if (b.seq > snap.match.seq && cards) {
        cards = applyBall(cards, b) ?? cards;
        last = { ...last, seq: b.seq, score: b.score };
      }
      this.set({ match: { ...last, nextOver: this.state.match?.nextOver ?? last.nextOver }, innings: cards });
    } catch { /* the next ball tries again */ } finally {
      this.refreshing = false;
    }
  }
}

const open = new Map<string, LiveMatch>();
export function liveMatch(id: string) {
  let m = open.get(id);
  if (!m) open.set(id, (m = new LiveMatch(id)));
  return m;
}
export function useLive(id: string): LiveState {
  const m = liveMatch(id);
  return useSyncExternalStore(m.subscribe, m.get);
}
