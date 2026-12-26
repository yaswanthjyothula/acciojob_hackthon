import pg from "pg";
import { clientConfig, type Db } from "../core/db.ts";

/** A message every server instance should hear. `m` is the match id. */
export interface BusEvent {
  k: string;
  m: string;
  [key: string]: any;
}

export interface Bus {
  /** False while the live subscription is down; the hub then polls faster. */
  readonly healthy: boolean;
  start(onEvent: (e: BusEvent) => void): Promise<void>;
  publish(e: BusEvent): Promise<void>;
  stop(): Promise<void>;
}

export const CHANNEL = "krikbuzz";

/** Fan-out through Postgres LISTEN/NOTIFY. The database announces each ball itself. */
export class PgBus implements Bus {
  healthy = false;
  private client?: pg.Client;
  private stopped = true;
  private retry?: NodeJS.Timeout;
  constructor(
    private db: Db,
    private url: string,
  ) {}

  async start(onEvent: (e: BusEvent) => void) {
    this.stopped = false;
    await this.connect(onEvent, 500);
  }

  private async connect(onEvent: (e: BusEvent) => void, delay: number): Promise<void> {
    if (this.stopped) return;
    const client = new pg.Client({ ...clientConfig(this.url), keepAlive: true });
    let lost = false;
    const again = () => {
      if (lost) return;
      lost = true;
      this.healthy = false;
      client.end().catch(() => {});
      if (!this.stopped) this.retry = setTimeout(() => void this.connect(onEvent, Math.min(delay * 2, 10_000)), delay);
    };
    client.on("error", again);
    client.on("end", again);
    client.on("notification", (n) => {
      if (n.payload) onEvent(JSON.parse(n.payload));
    });
    try {
      await client.connect();
      await client.query(`listen ${CHANNEL}`);
      if (this.stopped) return void client.end().catch(() => {});
      this.client = client;
      this.healthy = true;
    } catch (err: any) {
      console.error("event listener could not connect, polling instead:", err.message);
      again();
    }
  }

  async publish(e: BusEvent) {
    await this.db.query("select pg_notify($1, $2)", [CHANNEL, JSON.stringify(e)]);
  }

  async stop() {
    this.stopped = true;
    this.healthy = false;
    clearTimeout(this.retry);
    await this.client?.end().catch(() => {});
    this.client = undefined;
  }
}
