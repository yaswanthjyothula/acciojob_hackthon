import { useSyncExternalStore } from "react";
import { applyBall } from "../../shared/apply.ts";
import { standing } from "../../shared/cricket.ts";
import type {
  Ball,
  ChatMessage,
  InningsCard,
  MatchInfo,
  NextOver,
  ServerEvent,
  Snapshot,
  SquadPlayer,
} from "../../shared/types.ts";
import { api, ApiError } from "./api.ts";
import { moveBoard } from "./board.ts";
import { wearKit } from "./kit.ts";

export type Status = "loading" | "live" | "reconnecting" | "offline" | "missing";
export interface LiveState {
  status: Status;
  match: MatchInfo | null;
  innings: InningsCard[];
  squads: Record<string, SquadPlayer[]>;
  /** Every ball of the match being played, oldest first, without the ones a scorer took back. */
  balls: Ball[];
  latest: Ball | null;
  /** The newest sequence number seen. A correction has one too. */
  seq: number;
  fans: number;
  chat: ChatMessage[];
  overs: { fixture: number; innings: number; over: number; runs: number; bucket: string } | null;
  /** How many missed balls the last reconnect brought back. */
  caughtUp: { count: number; at: number } | null;
  /** The scorer took this ball back. */
  corrected: { ball: Ball; at: number } | null;
  /** Fans cheering, this one included. */
  cheers: { n: number; at: number } | null;
  savedAt: string | null;
  /** Goes up when something other than a ball changed: the toss, a new bowler, rain. */
  changes: number;
}

const EMPTY: LiveState = {
  status: "loading",
  match: null,
  innings: [],
  squads: {},
  balls: [],
  latest: null,
  seq: 0,
  fans: 0,
  chat: [],
  overs: null,
  caughtUp: null,
  corrected: null,
  cheers: null,
  savedAt: null,
  changes: 0,
};

const HIDDEN_LIMIT = 120_000;
/** After this much silence, ask the server if it is still there. Give up if it doesn't answer. */
const QUIET = 4000;
const ANSWER = 3000;

/**
 * One live match in the browser. It remembers the last seq it has seen. Whenever the socket
 * drops, for any reason, it reconnects with ?since=<that seq> and the server sends the rest.
 */
export class LiveMatch {
  state = EMPTY;
  private watchers = new Set<() => void>();
  private ws?: WebSocket;
  private tries = 0;
  private timer?: ReturnType<typeof setTimeout>;
  private slow?: ReturnType<typeof setTimeout>;
  private quiet?: ReturnType<typeof setTimeout>;
  private hiddenTimer?: ReturnType<typeof setTimeout>;
  private running = false;
  private replaying = 0;
  private refreshing = false;
  private again = false;
  private everLive = false;
  private loaded = false;
  /** The scorecard already includes every ball up to this one. */
  private cardSeq = 0;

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
    const m = this.state.match;
    if (m) wearKit(m.batting.colour, m.bowling.colour);
    if (patch.match) moveBoard(patch.match);
    this.watchers.forEach((fn) => fn());
  }

  private start() {
    this.running = true;
    document.addEventListener("visibilitychange", this.onVisibility);
    addEventListener("online", this.reconnectNow);
    addEventListener("offline", this.onOffline);
    addEventListener("pagehide", this.save);
    void this.load();
  }
  private stop() {
    this.save();
    this.running = false;
    document.removeEventListener("visibilitychange", this.onVisibility);
    removeEventListener("online", this.reconnectNow);
    removeEventListener("offline", this.onOffline);
    removeEventListener("pagehide", this.save);
    [this.timer, this.slow, this.quiet, this.hiddenTimer].forEach(clearTimeout);
    this.slow = undefined;
    this.ws?.close();
    this.ws = undefined;
  }

  // A forgotten background tab costs everyone money. It gets every ball back when it returns.
  private onVisibility = () => {
    clearTimeout(this.hiddenTimer);
    if (!document.hidden) return this.reconnectNow();
    this.save(); // a phone may never come back to this page
    this.hiddenTimer = setTimeout(() => {
      clearTimeout(this.timer);
      this.ws?.close();
    }, HIDDEN_LIMIT);
  };
  reconnectNow = () => {
    if (!this.running || (this.ws && this.ws.readyState <= WebSocket.OPEN)) return;
    clearTimeout(this.timer);
    this.tries = 0;
    if (this.loaded) this.connect();
    else void this.load();
  };

  private saveKey = () => `krikbuzz.saved.${this.id}`;
  /** Keeps the scorecard on this device for when there is no network: after each over, and whenever the feed or the page goes away. */
  private save = () => {
    const { status, match, innings, balls, squads } = this.state;
    if (!match || status !== "live") return;
    const copy: Snapshot = { match, innings, squads, balls: balls.slice(-60), savedAt: new Date().toISOString() };
    try {
      localStorage.setItem(this.saveKey(), JSON.stringify(copy));
    } catch {
      /* full or private: no offline copy */
    }
  };
  private showSaved() {
    if (this.state.match) return this.set({ status: "offline" });
    try {
      const s: Snapshot | null = JSON.parse(localStorage.getItem(this.saveKey()) ?? "null");
      if (s)
        return this.set({
          status: "offline",
          match: s.match,
          innings: s.innings,
          squads: s.squads ?? {},
          balls: s.balls,
          latest: s.balls.at(-1) ?? null,
          savedAt: s.savedAt,
        });
    } catch {
      /* fall through */
    }
    this.set({ status: "offline" });
  }

  private async load() {
    try {
      const [snap, all, chat] = await Promise.all([
        api<Snapshot>("GET", `/matches/${this.id}`),
        api<{ balls: Ball[] }>("GET", `/matches/${this.id}/balls?since=0`),
        api<{ messages: ChatMessage[] }>("GET", `/matches/${this.id}/chat`),
      ]);
      const balls = standing(all.balls.filter((b) => b.seq <= snap.match.seq));
      this.tries = 0;
      this.loaded = true;
      this.cardSeq = snap.match.seq;
      this.set({
        status: "live",
        match: snap.match,
        innings: snap.innings,
        squads: snap.squads,
        balls,
        latest: balls.at(-1) ?? null,
        seq: snap.match.seq,
        chat: chat.messages,
        savedAt: null,
      });
      this.save();
      this.connect();
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) return this.gone();
      if (!this.running) return;
      this.showSaved();
      this.timer = setTimeout(() => void this.load(), Math.min(15_000, 1000 * 2 ** this.tries++));
    }
  }

  private connect() {
    if (!this.running) return;
    clearTimeout(this.timer);
    this.ws?.close();
    const ws = new WebSocket(
      `${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/ws?matchId=${this.id}&since=${this.state.seq}`,
    );
    this.ws = ws;
    ws.onmessage = (m) => {
      if (this.ws === ws) this.receive(JSON.parse(m.data));
    };
    ws.onclose = (e) => (e.code === 4404 && this.ws === ws ? this.gone() : this.lost(ws));
    this.listen(ws);
  }

  /** There is no such match, or it was taken down while we watched. Nothing to reconnect to, and nothing to keep. */
  private gone() {
    [this.timer, this.slow, this.quiet].forEach(clearTimeout);
    this.slow = undefined;
    const ws = this.ws;
    this.ws = undefined;
    ws?.close();
    this.loaded = false;
    this.set({ status: "missing" });
    try {
      localStorage.removeItem(this.saveKey());
    } catch {
      /* private mode: there was no copy */
    }
  }

  /** Lets go of a socket and plans the next one, without waiting for a dead network to confirm the close. */
  private lost(ws: WebSocket | undefined) {
    if (!ws || this.ws !== ws) return;
    this.save();
    this.ws = undefined;
    ws.close();
    clearTimeout(this.quiet);
    if (!this.running || document.hidden) return;
    // Planned reconnects take a few hundred milliseconds. Only mention the slow ones.
    this.slow ??= setTimeout(
      () => this.set({ status: navigator.onLine ? "reconnecting" : "offline", savedAt: new Date().toISOString() }),
      navigator.onLine ? 2500 : 0,
    );
    const wait = this.tries++ ? Math.min(10_000, 500 * 2 ** this.tries) * (0.5 + Math.random() / 2) : 100;
    this.timer = setTimeout(() => this.connect(), wait);
  }
  private onOffline = () => this.lost(this.ws);

  /** A dead network can leave a socket "open" for minutes, so silence is checked with a ping. */
  private listen(ws: WebSocket) {
    clearTimeout(this.quiet);
    this.quiet = setTimeout(() => {
      if (ws.readyState === WebSocket.OPEN) ws.send('{"type":"ping"}');
      this.quiet = setTimeout(() => this.lost(ws), ANSWER);
    }, QUIET);
  }

  /** Goes silent for a while, then reconnects as it would after any lost network. The home page has a button for it. */
  cut(ms: number) {
    const ws = this.ws;
    if (!ws) return;
    this.ws = undefined;
    ws.close();
    [this.quiet, this.timer, this.slow].forEach(clearTimeout);
    this.slow = undefined;
    this.set({ status: "offline", caughtUp: null, savedAt: new Date().toISOString() });
    this.timer = setTimeout(() => this.connect(), ms);
  }

  /** Shown at once here, and on everyone else's screen a moment later. */
  cheer() {
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send('{"type":"cheer"}');
    this.set({ cheers: { n: 1, at: Date.now() } });
  }

  private receive(e: ServerEvent) {
    if (this.ws) this.listen(this.ws);
    switch (e.type) {
      case "hello":
        this.replaying = this.everLive ? e.replaying : 0;
        break;
      case "live":
        this.tries = 0;
        clearTimeout(this.slow);
        this.slow = undefined;
        this.set({
          status: "live",
          savedAt: null,
          ...(this.replaying > 1 ? { caughtUp: { count: this.replaying, at: Date.now() } } : {}),
        });
        if (this.everLive) {
          void this.refresh();
          void this.reloadChat();
        } // things other than balls can change while we were away
        this.everLive = true;
        this.replaying = 0;
        break;
      case "ball":
      case "undo":
        this.onBall(e);
        break;
      case "match":
        this.set({ changes: this.state.changes + 1 });
        void this.refresh();
        break;
      case "edit":
        this.rewrite((b) => (b.seq === e.ball.seq ? e.ball : b));
        break;
      case "commentary": {
        const lines = new Map(e.items.map((i) => [i.seq, i.text]));
        this.rewrite((b) => (lines.has(b.seq) ? { ...b, commentary: lines.get(b.seq)!, commentarySource: "ai" } : b));
        break;
      }
      case "chat":
        if (!this.state.chat.some((m) => m.id === e.message.id))
          this.set({ chat: [...this.state.chat, e.message].slice(-100) });
        break;
      case "chat-hidden":
        this.set({ chat: this.state.chat.filter((m) => m.id !== e.id) });
        break;
      case "cheer":
        this.set({ cheers: { n: e.n, at: Date.now() } });
        break;
      case "presence":
        this.set({ fans: e.fans });
        break;
      case "over":
        this.set({ overs: e });
        this.save();
        break;
      case "innings":
        if (this.state.match?.mode === "manual") void this.refresh();
        this.save();
        break;
      case "summary":
        this.set({
          innings: this.state.innings.map((c) =>
            c.innings === e.innings && this.state.match?.fixture === e.fixture ? { ...c, summary: e.summary } : c,
          ),
        });
        break;
    }
  }
  private rewrite(change: (b: Ball) => Ball) {
    const balls = this.state.balls.map(change);
    this.set({ balls, latest: balls.at(-1) ?? null });
  }
  private async reloadChat() {
    try {
      this.set({ chat: (await api<{ messages: ChatMessage[] }>("GET", `/matches/${this.id}/chat`)).messages });
    } catch {
      /* the old messages stay */
    }
  }

  private onBall(b: Ball) {
    const { match, seq, balls, innings } = this.state;
    if (b.seq <= seq || !match) return;
    const same = match.fixture === b.fixture;
    if (seq && b.seq !== seq + 1 && same) return this.lost(this.ws); // a gap: ask again from the last good ball
    if (b.type === "undo") {
      const ball = balls.find((x) => x.seq === b.undoes);
      const left = balls.filter((x) => x.seq !== b.undoes);
      this.set({
        seq: b.seq,
        balls: left,
        latest: left.at(-1) ?? null,
        match: { ...match, seq: b.seq, score: b.score, result: null },
        ...(ball ? { corrected: { ball, at: Date.now() } } : {}),
      });
      return void this.refresh();
    }
    const cards = !same ? null : b.seq <= this.cardSeq ? innings : applyBall(innings, b, balls);
    if (cards) this.cardSeq = Math.max(this.cardSeq, b.seq);
    this.set({
      seq: b.seq,
      latest: b,
      balls: same ? [...balls, b] : [b],
      match: {
        ...match,
        fixture: b.fixture,
        seq: b.seq,
        innings: b.innings,
        score: b.score,
        nextOver: nextOver(match, b),
        result: null,
      },
      ...(cards ? { innings: cards } : {}),
    });
    if (!cards) void this.refresh();
  }

  /** A new innings, a correction, the toss: fetch the card again, then add any balls that arrived meanwhile. */
  private async refresh() {
    if (this.refreshing) return void (this.again = true);
    this.refreshing = true;
    try {
      const snap = await api<Snapshot>("GET", `/matches/${this.id}`);
      const { balls } = this.state;
      const newer = balls.filter((b) => b.seq > snap.match.seq);
      const innings = newer.reduce((cards, b) => applyBall(cards, b, balls) ?? cards, snap.innings);
      const b = newer.at(-1);
      const match = b ? { ...snap.match, seq: b.seq, score: b.score, nextOver: nextOver(snap.match, b) } : snap.match;
      this.cardSeq = match.seq;
      // A snapshot can be newer than the socket. Only the socket moves state.seq on, or a ball would be skipped.
      this.set({ match, innings, squads: snap.squads });
      this.save();
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) this.gone();
      /* otherwise the next ball tries again */
    } finally {
      this.refreshing = false;
      if (this.again) {
        this.again = false;
        void this.refresh();
      }
    }
  }
}

/** The over fans can still call. The one being bowled is already locked. */
function nextOver(m: MatchInfo, b: Ball): NextOver | null {
  if (b.inningsDone)
    return b.innings === 1 ? { innings: 2, over: 1 } : m.mode === "auto" ? { innings: 1, over: 1 } : null;
  return b.over + 1 <= m.overs ? { innings: b.innings, over: b.over + 1 } : null;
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
