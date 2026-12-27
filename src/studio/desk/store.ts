import { useEffect, useMemo, useSyncExternalStore } from "react";
import { ballWords } from "../../../shared/cricket.ts";
import {
  preview,
  playerOf,
  Refused,
  steps,
  withHistory,
  type Action,
  type Desk,
  type DeskBall,
} from "../../../shared/desk.ts";
import type { DeskReply, Scorer, ScoreReply } from "../../../shared/studio.ts";
import { api, ApiError } from "../../lib/api.ts";

type Each<T> = T extends unknown ? Omit<T, "id" | "after"> : never;
export type Press = Each<Action>;
export type Detail = Partial<Pick<DeskBall, "length" | "speed">> & {
  angle?: number | null;
  distance?: number | null;
  commentary?: string;
};

export interface DeskState {
  status: "loading" | "ready" | "missing" | "simulated" | "failed";
  problem: string;
  /** The desk with every press on it, sent or not. This is what the scorer sees. */
  view: Desk | null;
  can: { score: boolean; manage: boolean };
  scorers: Scorer[];
  listing: DeskReply["listing"];
  link: "saved" | "sending" | "offline";
  /** Presses the server hasn't confirmed. */
  waiting: number;
  /** One press was refused, so it and those after it are not in the book. */
  refused: { reason: string; stale: boolean; lost: Action[] } | null;
  /** From the scorer's tap to this same ball arriving on the public feed. */
  reachedMs: number | null;
}

/** Plays queued presses on top of what the server last confirmed. */
export function replay(base: Desk, queue: Action[]): Desk {
  return queue.reduce((d, a) => {
    try {
      return preview(d, a) ?? d;
    } catch {
      return d;
    }
  }, base);
}

/** Gives presses new ids and places, so they can follow whatever is in the book now. */
function rebase(base: Desk, lost: Action[], id: () => string): Action[] {
  const out: Action[] = [];
  let d = base;
  for (const a of lost) {
    const next = { ...a, id: id(), after: d.seq } as Action;
    try {
      const after = preview(d, next);
      if (after) {
        out.push(next);
        d = after;
      }
    } catch {
      /* it no longer makes sense, so leave it out */
    }
  }
  return out;
}

export function describe(d: Desk, a: Action): string {
  if (a.kind === "ball") {
    const o = a.ball;
    const runs = (o.bat ?? 0) + (o.extras ?? 0);
    return ballWords({ isWicket: !!o.wicket, wicketKind: o.wicket ?? null, extraType: o.extra ?? null, runs });
  }
  return a.kind === "bowler"
    ? `${playerOf(d, a.player)?.name ?? "New bowler"} to bowl`
    : a.kind === "swap"
      ? "ends swapped"
      : a.kind;
}

const START: DeskState = {
  status: "loading",
  problem: "",
  view: null,
  can: { score: false, manage: false },
  scorers: [],
  listing: "link",
  link: "saved",
  waiting: 0,
  refused: null,
  reachedMs: null,
};

const uuid = () => crypto.randomUUID();

/**
 * The scoring desk's memory. A press shows at once, waits in a queue, and is sent in order.
 * The queue is saved on this device, so a dead signal, a reload or a flat battery loses nothing,
 * and the server ignores a press it has already seen, so nothing is added twice.
 */
export class DeskStore {
  state = START;
  private base: Desk | null = null;
  private queue: Action[] = [];
  /** How many presses at the front of the queue are on their way right now. */
  private flying = 0;
  private sending: Promise<void> | null = null;
  private retry?: ReturnType<typeof setTimeout>;
  private tries = 0;
  private pressed = new Map<number, number>();
  private watchers = new Set<() => void>();

  constructor(readonly id: string) {}
  watch = (fn: () => void) => {
    this.watchers.add(fn);
    return () => {
      this.watchers.delete(fn);
    };
  };
  get = () => this.state;
  private set(patch: Partial<DeskState> = {}) {
    this.state = {
      ...this.state,
      ...patch,
      view: this.base && replay(this.base, this.queue),
      waiting: this.queue.length,
    };
    this.watchers.forEach((fn) => fn());
  }

  private key = () => `krikbuzz.desk.${this.id}`;
  private save() {
    if (!this.base) return;
    try {
      localStorage.setItem(
        this.key(),
        JSON.stringify({ base: { ...this.base, balls: this.base.balls.slice(-60) }, queue: this.queue }),
      );
    } catch {
      /* full or private: the queue lives until reload */
    }
  }
  private saved(): { base: Desk; queue: Action[] } | null {
    try {
      return JSON.parse(localStorage.getItem(this.key()) ?? "null");
    } catch {
      return null;
    }
  }

  open() {
    addEventListener("online", this.wake);
    void this.load();
  }
  close() {
    removeEventListener("online", this.wake);
    clearTimeout(this.retry);
  }
  private wake = () => {
    this.tries = 0;
    void this.flush();
  };

  async load() {
    const saved = this.saved();
    if (!this.base && saved?.queue?.length) {
      // balls from last time that never reached the server
      this.base = saved.base;
      this.queue = saved.queue;
      this.set({ status: "ready", can: { score: true, manage: false } });
      await this.flush();
    }
    try {
      const r = await api<DeskReply>("GET", `/studio/matches/${this.id}`);
      if (!this.queue.length) this.base = r.desk;
      this.set({
        status: "ready",
        can: r.can,
        scorers: r.scorers,
        listing: r.listing,
        link: this.queue.length ? this.state.link : "saved",
      });
      this.save();
    } catch (err) {
      const x = err as ApiError;
      if (x.status === 0 && (this.base ?? saved?.base)) {
        this.base ??= saved!.base;
        this.set({ status: "ready", link: "offline", can: { score: true, manage: false } });
        this.retry = setTimeout(() => void this.load(), 5000);
      } else
        this.set({
          status: x.status === 404 ? "missing" : x.status === 409 ? "simulated" : "failed",
          problem: x.message,
        });
    }
  }

  /** Does something at the desk. Resolves to null, or to the reason it can't be done. */
  async press(p: Press): Promise<string | null> {
    const view = this.state.view;
    if (!view) return "The match is still loading.";
    const action = { id: uuid(), after: view.seq, ...p } as Action;
    try {
      const next = preview(view, action);
      if (!next) return await this.ask([action]);
      if (steps(action.kind)) this.pressed.set(next.seq, performance.now());
      this.queue = [...this.queue, action];
      this.set({ refused: null });
      this.save();
      void this.flush();
      return null;
    } catch (err) {
      if (err instanceof Refused) return err.message;
      throw err;
    }
  }

  /** Takes back the last press if it is still on this device, or the last ball if it is already in the book. */
  async undo(): Promise<string | null> {
    if (this.queue.length <= this.flying) return this.takeBack(1);
    this.drop();
    return null;
  }
  /** Goes back to before one of the last balls. `n` is how many balls that takes out. */
  async rewind(n: number): Promise<string | null> {
    while (n > 0 && this.queue.length > this.flying) n -= Number(this.drop().kind === "ball");
    return n ? this.takeBack(n) : null;
  }
  private drop() {
    const last = this.queue.at(-1)!;
    this.queue = this.queue.slice(0, -1);
    this.set();
    this.save();
    return last;
  }
  private takeBack = (n: number) =>
    this.ask(Array.from({ length: n }, () => ({ id: uuid(), after: 0, kind: "undo" }) as Action));

  /** Waits until everything is sent. Null if it can't be. */
  private async settled(): Promise<number | null> {
    await this.flush();
    return this.queue.length ? null : this.base!.seq;
  }

  /** For things only the server can decide: the toss, starting an innings, rain, a correction. */
  private async ask(actions: Action[]): Promise<string | null> {
    const seq = await this.settled();
    if (seq === null)
      return "This needs a connection. Your balls are safe on this device and will be sent as soon as you have one.";
    try {
      this.set({ link: "sending" });
      this.accept(
        await api<ScoreReply>("POST", `/studio/matches/${this.id}/score`, {
          actions: actions.map((a, i) => ({ ...a, after: seq + i * steps(a.kind) })),
        }),
      );
      return null;
    } catch (err) {
      const { status, message, data } = err as ApiError<ScoreReply>;
      if (data.desk) this.accept({ done: [], ...data, desk: data.desk });
      this.set({ link: status === 0 ? "offline" : "saved" });
      return message;
    }
  }

  private accept(r: ScoreReply) {
    this.base = this.base ? withHistory(this.base, r.desk) : r.desk;
    this.queue = this.queue.filter((a) => !r.done.includes(a.id));
    this.tries = 0;
    this.set({ link: this.queue.length ? "sending" : "saved" });
    this.save();
  }

  flush(): Promise<void> {
    clearTimeout(this.retry);
    this.sending ??= this.send().finally(() => {
      this.sending = null;
    });
    return this.sending;
  }
  private async send() {
    while (this.queue.length) {
      const batch = this.queue.slice(0, 60);
      this.flying = batch.length;
      this.set({ link: "sending" });
      try {
        this.accept(await api<ScoreReply>("POST", `/studio/matches/${this.id}/score`, { actions: batch }));
      } catch (err) {
        const { status, message, code, data } = err as ApiError<ScoreReply>;
        if (status === 0 || status === 429 || status >= 500) {
          // the balls are fine, the road isn't
          this.set({ link: "offline" });
          this.retry = setTimeout(() => void this.flush(), Math.min(15_000, 1000 * 2 ** this.tries++));
          return;
        }
        const lost = this.queue.filter((a) => !data.done?.includes(a.id));
        if (data.desk) this.base = withHistory(this.base!, data.desk);
        this.queue = [];
        this.set({ link: "saved", refused: { reason: message, stale: code === "stale", lost } });
        this.save();
        return;
      } finally {
        this.flying = 0;
      }
    }
  }

  /** After a refusal: put the lost presses on top of what is in the book now, or let them go. */
  resolve(keep: boolean) {
    const lost = this.state.refused?.lost ?? [];
    if (keep && this.base) this.queue = rebase(this.base, lost, uuid);
    this.set({ refused: null });
    this.save();
    void this.flush();
  }

  /** The public feed delivered this seq. Either it is our ball coming back, or somebody else scored. */
  heard(seq: number) {
    const at = this.pressed.get(seq);
    if (at !== undefined) {
      this.pressed.delete(seq);
      this.set({ reachedMs: Math.round(performance.now() - at) });
    }
    if (this.base && seq > this.base.seq) this.sync();
  }
  /** Reads the desk again, unless presses of our own are about to answer the question. */
  sync() {
    if (!this.sending && !this.queue.length) void this.load();
  }

  /** Where the ball went, how it was bowled, or the scorer's own words. A ball still on this device carries them along. */
  async detail(seq: number, change: Detail): Promise<string | null> {
    const at = this.queue.findIndex((a) => a.kind === "ball" && a.after === seq - 1);
    if (at >= this.flying && at >= 0) {
      const tidy = Object.fromEntries(Object.entries(change).map(([k, v]) => [k, v ?? undefined]));
      this.queue = this.queue.map((a, i) =>
        i === at && a.kind === "ball" ? { ...a, ball: { ...a.ball, ...tidy } } : a,
      );
      this.set();
      this.save();
      return null;
    }
    if (at >= 0) await this.flush();
    try {
      const { ball } = await api<{ ball: DeskBall }>("PATCH", `/studio/matches/${this.id}/balls/${seq}`, change);
      if (this.base) this.base = { ...this.base, balls: this.base.balls.map((b) => (b.seq === seq ? ball : b)) };
      this.set();
      return null;
    } catch (err) {
      return (err as ApiError).message;
    }
  }

  /** Runs a request that answers with the desk, such as saving a lineup or adding a scorer. */
  async change(run: () => Promise<Partial<DeskReply>>): Promise<string | null> {
    try {
      const r = await run();
      if (r.desk) this.base = this.base ? withHistory(this.base, r.desk) : r.desk;
      this.set({
        ...(r.can ? { can: r.can } : {}),
        ...(r.scorers ? { scorers: r.scorers } : {}),
        ...(r.listing ? { listing: r.listing } : {}),
      });
      this.save();
      return null;
    } catch (err) {
      return (err as ApiError).message;
    }
  }
}

export function useDesk(id: string) {
  const store = useMemo(() => new DeskStore(id), [id]);
  useEffect(() => {
    store.open();
    return () => store.close();
  }, [store]);
  return [store, useSyncExternalStore(store.watch, store.get)] as const;
}
