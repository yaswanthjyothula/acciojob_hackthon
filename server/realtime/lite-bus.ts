import type { PGlite } from "@electric-sql/pglite";
import type { Db } from "../core/db.ts";
import { CHANNEL, type Bus, type BusEvent } from "./bus.ts";

/** The same NOTIFY events the real server hears, delivered by the in-process database. */
export class LiteBus implements Bus {
  healthy = false;
  /** Lets a test lose messages on purpose. */
  drop: (e: BusEvent) => boolean = () => false;
  private off?: () => Promise<void>;
  constructor(
    private lite: PGlite,
    private db: Db,
  ) {}
  async start(onEvent: (e: BusEvent) => void) {
    this.off = await this.lite.listen(CHANNEL, (p) => {
      const e = JSON.parse(p);
      if (!this.drop(e)) onEvent(e);
    });
    this.healthy = true;
  }
  async publish(e: BusEvent) {
    await this.db.query("select pg_notify($1, $2)", [CHANNEL, JSON.stringify(e)]);
  }
  async stop() {
    await this.off?.();
    this.off = undefined;
    this.healthy = false;
  }
}
