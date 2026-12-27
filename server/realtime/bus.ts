import { Client } from "pg";
import type { DeskBall } from "../../shared/desk.ts";
import type { Bucket, ChatMessage, Summary } from "../../shared/types.ts";
import { clientConfig, type Db } from "../core/db.ts";
import { reason } from "../core/errors.ts";

/**
 * A message every server instance should hear: what kind it is, and which match it is about.
 * The database sends the first five itself, in the same transaction as the change they describe.
 */
export type BusEvent = { m: string; /** Its number, if it was announced through the database. */ no?: number } & (
  | { k: "ball"; b: DeskBall }
  | { k: "edit"; b: DeskBall }
  | { k: "match" }
  | { k: "over"; fixture: number; innings: number; over: number; runs: number; bucket: Bucket }
  | { k: "innings"; fixture: number; innings: number; result: string | null }
  | { k: "summary"; fixture: number; innings: number; summary: Summary }
  | { k: "commentary"; items: { seq: number; text: string }[] }
  | { k: "chat"; message: ChatMessage }
  | { k: "chat-hidden"; id: number }
  | { k: "cheer"; n: number }
  | { k: "presence"; from: string; n: number }
);

export interface Bus {
  /** False while this instance can't listen. It then hears everything a little later, by reading. */
  readonly healthy: boolean;
  start(onEvent: (e: BusEvent) => void): Promise<void>;
  publish(e: BusEvent): Promise<void>;
  stop(): Promise<void>;
}

export const CHANNEL = "krikbuzz";

/** How often an instance that can't listen reads the announcements. */
const READ_MS = 500;
/** One that can listen still checks every five seconds that it heard them all. */
const CHECK_EVERY = 10;
/** An announcement gets its number a moment before others can see it, so each read looks back over the last few. */
const LOOK_BACK = 100;

/**
 * Fan-out through Postgres LISTEN/NOTIFY. The database announces each ball itself, and keeps every
 * announcement for five minutes. So an instance that gets no line, or loses it, still misses nothing.
 */
export class PgBus implements Bus {
  healthy = false;
  private client?: Client;
  /** Goes up with every start and stop, so work left over from an earlier start can tell that it is over. */
  private session = 0;
  private retry?: NodeJS.Timeout;
  private reader?: NodeJS.Timeout;
  private reading?: Promise<void>;
  private onEvent: (e: BusEvent) => void = () => {};
  /** Drops the line and asks for a new one. */
  private redial = () => {};
  /** The newest announcement passed on, and the ones before it that were. */
  private last: number | null = null;
  private passed = new Set<number>();
  constructor(
    private db: Db,
    private url: string,
  ) {}

  async start(onEvent: (e: BusEvent) => void) {
    const session = ++this.session;
    this.onEvent = onEvent;
    this.last = null;
    this.passed.clear();
    await this.read();
    if (session !== this.session) return;
    let turn = 0;
    this.reader = setInterval(() => {
      if (!this.healthy || ++turn % CHECK_EVERY === 0) void this.read();
    }, READ_MS);
    await this.connect(session, 500);
  }

  private async connect(session: number, delay: number): Promise<void> {
    const over = () => session !== this.session;
    if (over()) return;
    const client = new Client({ ...clientConfig(this.url), keepAlive: true });
    let lost = false;
    const again = () => {
      if (lost) return;
      lost = true;
      client.end().catch(() => {});
      if (over()) return;
      this.healthy = false;
      this.retry = setTimeout(() => void this.connect(session, Math.min(delay * 2, 10_000)), delay);
    };
    client.on("error", again);
    client.on("end", again);
    client.on("notification", (n) => {
      if (n.payload && !lost && !over()) this.pass(JSON.parse(n.payload));
    });
    try {
      await client.connect();
      await client.query(`listen ${CHANNEL}`);
      if (over()) return void client.end().catch(() => {});
      this.client = client;
      this.redial = again;
      this.healthy = true;
      await this.reading;
      await this.read(); // what was announced before the line was open
    } catch (err) {
      if (delay === 500) console.error("could not listen, reading the announcements instead:", reason(err));
      again();
    }
  }

  /** Passes an event on, unless it was already. */
  private pass(e: BusEvent) {
    if (e.no !== undefined) {
      if (this.passed.has(e.no)) return;
      this.passed.add(e.no);
      if (this.last !== null) this.last = Math.max(this.last, e.no);
      if (this.passed.size > 10 * LOOK_BACK)
        for (const no of this.passed) if (no <= this.last! - LOOK_BACK) this.passed.delete(no);
    }
    this.onEvent(e);
  }

  private read() {
    return (this.reading ??= this.readOnce().finally(() => (this.reading = undefined)));
  }

  /** Passes on what this instance didn't hear. The first time, it only notes how far the announcements have got. */
  private async readOnce() {
    const { session, last } = this;
    try {
      if (last === null) {
        const rows = await this.db.query("select id from krikbuzz.announcements order by id desc limit $1", [
          LOOK_BACK,
        ]);
        if (session !== this.session) return;
        for (const r of rows) this.passed.add(r.id);
        this.last = rows[0]?.id ?? 0;
        return;
      }
      const from = last - LOOK_BACK;
      const missed = await this.db.query(
        `select id, event, at < clock_timestamp() - interval '2 seconds' as old from krikbuzz.announcements
        where id > $1 and id <> all ($2::bigint[]) order by id`,
        [from, [...this.passed].filter((no) => no > from)],
      );
      if (session !== this.session) return;
      for (const r of missed) this.pass({ ...r.event, no: r.id });
      // A line can look open long after it has died. Then this is the first sign of it.
      if (this.healthy && missed.some((r) => r.old)) this.redial();
    } catch (err) {
      console.error("could not read the announcements, will retry:", reason(err));
    }
  }

  async publish(e: BusEvent) {
    await this.db.query("select krikbuzz.announce($1)", [JSON.stringify(e)]);
  }

  async stop() {
    this.session++;
    this.healthy = false;
    clearTimeout(this.retry);
    clearInterval(this.reader);
    const hungUp = this.client?.end().catch(() => {});
    this.client = undefined;
    await this.reading;
    // A dead line never says goodbye.
    await Promise.race([hungUp, new Promise((r) => setTimeout(r, 1000))]);
  }
}
