import { sessionUrl, type Db } from "../core/db.ts";
import { PgBus, type Bus } from "./bus.ts";
import { RedisBus } from "./redis-bus.ts";

/** Postgres alone is enough for a few instances. Set REDIS_URL to spread to many. */
export function chooseBus(db: Db): Bus {
  const pg = new PgBus(db, sessionUrl()!);
  return process.env.REDIS_URL ? new RedisBus(pg, process.env.REDIS_URL) : pg;
}
