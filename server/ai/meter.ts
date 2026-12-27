import type { Db } from "../core/db.ts";
import { providersReady, type Feature, type Llm } from "./llm.ts";

const ADD = `insert into krikbuzz.ai_stats (hour, feature, calls, failed, rejected, ms)
  values (date_trunc('hour', now()), $1, $2, $3, $4, $5)
  on conflict (hour, feature) do update set
    calls = ai_stats.calls + excluded.calls, failed = ai_stats.failed + excluded.failed,
    rejected = ai_stats.rejected + excluded.rejected, ms = ai_stats.ms + excluded.ms`;

/** Counting must never break the thing being counted. */
const add = (db: Db, ...values: unknown[]) =>
  db.query(ADD, values).then(
    () => {},
    (err) => console.error("could not count an AI call:", err.message),
  );

/** Counts every call to a model, so Studio can show what the AI is doing and how often it fails. */
export const metered =
  (db: Db, llm: Llm, ready = () => providersReady().length > 0): Llm =>
  async (o) => {
    const start = Date.now();
    const reply = await llm(o);
    if (reply !== null || ready()) await add(db, o.feature, 1, Number(reply === null), 0, Date.now() - start);
    return reply;
  };

/** Counts lines a model wrote that failed the fact check and were thrown away. */
export const rejected = (db: Db, feature: Feature, n: number) => add(db, feature, 0, 0, n, 0);

/** How many answers a feature has had since the day's quota began. Google's day begins at midnight in California. */
export const answersToday = async (db: Db, feature: Feature) => {
  const [row] = await db.query(
    `select coalesce(sum(calls - failed), 0)::int as n from krikbuzz.ai_stats where feature = $1
    and hour >= date_trunc('day', now() at time zone 'America/Los_Angeles') at time zone 'America/Los_Angeles'`,
    [feature],
  );
  return row!.n as number;
};
