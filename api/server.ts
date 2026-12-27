import { openDb } from "../server/core/db.ts";
import { createServer } from "../server/index.ts";
import { chooseBus } from "../server/realtime/choose-bus.ts";

/**
 * Vercel puts an instance to sleep when its last request ends, open connections and all. This makes it wait for
 * one more thing. It is what waitUntil() in @vercel/functions does, without the 24 packages that come with it.
 */
const stayAwake = (work: Promise<void>) => {
  const vercel = Reflect.get(globalThis, Symbol.for("@vercel/request-context")) as
    { get?(): { waitUntil?(work: Promise<void>): void } | undefined } | undefined;
  vercel?.get?.()?.waitUntil?.(work);
};

const db = openDb();
export default createServer({ db, bus: chooseBus(db), stayAwake }).server;

// Wicket alerts and status checks start in the database, so it has to know where the site is.
const { VERCEL_ENV, VERCEL_PROJECT_PRODUCTION_URL: address } = process.env;
if (VERCEL_ENV === "production" && address)
  db.query(
    `insert into krikbuzz.config (key, value) values ('site_url', $1)
    on conflict (key) do update set value = excluded.value where config.value <> excluded.value`,
    [`https://${address}`],
  ).catch((err) => console.error("could not save the site's address:", err.message));
