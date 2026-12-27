import type { Incident, Light, SiteFacts, SiteStatus, StatusPart } from "../../shared/site.ts";
import { providersReady } from "../ai/llm.ts";
import type { Db } from "../core/db.ts";

const PARTS: Pick<StatusPart, "id" | "name" | "about">[] = [
  { id: "web", name: "Web app", about: "The pages and the match centre" },
  { id: "api", name: "API", about: "Scores, predictions, chat and Studio" },
  { id: "database", name: "Database", about: "Where every ball is stored" },
  { id: "feed", name: "Live feed", about: "A new ball on the demo every 2.5 seconds" },
  { id: "webhooks", name: "Webhooks", about: "Messages to Slack, Zapier and your own server" },
];

/** Whether each part passed, for one row of krikbuzz.checks. */
const GOOD: Record<StatusPart["id"], string> = {
  web: "web_ms is not null",
  api: "api_ms is not null",
  database: "db_ms is not null",
  feed: "feed",
  webhooks: "coalesce(hooks, false)",
};

const MS: Partial<Record<StatusPart["id"], string>> = { web: "web_ms", api: "api_ms", database: "db_ms" };

/** The columns of a query about every part: whether it passed and, where it is timed, how long it took. */
const columns = (passed: (test: string) => string, took: (ms: string) => string) =>
  PARTS.map(({ id }) => `${passed(GOOD[id])} as "${id}"${MS[id] ? `, ${took(MS[id])} as "${id}Ms"` : ""}`).join(", ");
const LATEST = columns(
  (test) => test,
  (ms) => ms,
);
const PER_DAY = columns(
  (test) => `count(*) filter (where ${test})::int`,
  (ms) => `avg(${ms})::int`,
);

/** The timer starts with the database. Until the site is up for the first time there is nobody to answer it. */
const SINCE = "(select min(at) from krikbuzz.checks where db_ms is not null)";
/** A check that has its answer, or that nobody answered within 45 seconds. The second kind counts as down. */
const DONE = `(at >= ${SINCE} and (at < clock_timestamp() - interval '45 seconds' or db_ms is not null))`;
const LAST_60_DAYS = `from krikbuzz.checks where ${DONE} and at > now() - interval '60 days'`;

/** Failed checks next to each other are one incident. A single miss can be the network, so an incident needs two. */
const incidents = ({ id, name }: Pick<StatusPart, "id" | "name">) => `
  select '${name}' as part, min(at) as at, max(at) as last, count(*)::int as n, bool_or(newest) as open
  from (
    select at, ok, n - row_number() over (partition by ok order by at) as run, n = total as newest
    from (
      select at, ${GOOD[id]} as ok, row_number() over (order by at) as n, count(*) over () as total ${LAST_60_DAYS}
    ) numbered
  ) runs
  where not ok group by run having count(*) >= 2`;

export class Status {
  constructor(private db: Db) {}

  /** Asks the site the way a visitor would: over the internet, by its public address. */
  async check(at: string | null) {
    const [{ started }] = (
      at ? [{ started: at }] : await this.db.query("select krikbuzz.start_check()::text as started")
    ) as [{ started: string }];
    const [site] = await this.db.query("select value from krikbuzz.config where key = 'site_url'");
    const time = async (run: () => Promise<unknown>) => {
      const t = performance.now();
      try {
        await run();
        return Math.round(performance.now() - t);
      } catch {
        return null;
      }
    };
    const get = (path: string) =>
      time(async () => {
        const r = await fetch(site!.value + path, {
          signal: AbortSignal.timeout(8000),
          headers: { "user-agent": "Krikbuzz-Status/1" },
        });
        if (!r.ok) throw new Error(String(r.status));
        await r.arrayBuffer();
      });
    const [web, api, db, late] = await Promise.all([
      site ? get("/") : null,
      site ? get("/api/health") : null,
      time(() => this.db.query("select 1")),
      this.db.query(
        `select count(*)::int as n from krikbuzz.deliveries
        where state = 'waiting' and tries = 0 and at < now() - interval '5 minutes'`,
      ),
    ]);
    await this.db.query("update krikbuzz.checks set web_ms = $2, api_ms = $3, db_ms = $4, hooks = $5 where at = $1", [
      started,
      web,
      api,
      db,
      late[0]!.n === 0,
    ]);
    return { checked: true };
  }

  async read(): Promise<SiteStatus> {
    const [days, [now], bad, [first]] = await Promise.all([
      this.db.query(
        `select to_char(at at time zone 'Asia/Kolkata', 'YYYY-MM-DD') as day, count(*)::int as checks, ${PER_DAY}
        ${LAST_60_DAYS} group by 1 order by 1`,
      ),
      this.db.query(`select at, ${LATEST} from krikbuzz.checks where ${DONE} order by at desc limit 1`),
      this.db.query(`${PARTS.map(incidents).join(" union all ")} order by at desc limit 20`),
      this.db.query(`select ${SINCE} as at`),
    ]);
    const fresh = now && Date.now() - new Date(now.at).getTime() < 15 * 60_000;
    const light = (id: StatusPart["id"]): Light =>
      !fresh ? "unknown" : !now[id] ? "down" : (now[`${id}Ms`] ?? 0) > 3000 ? "slow" : "ok";
    return {
      checkedAt: (now?.at ?? new Date()) as string,
      since: first?.at ?? null,
      parts: PARTS.map((p) => ({
        ...p,
        now: light(p.id),
        ms: fresh ? (now[`${p.id}Ms`] ?? null) : null,
        days: days.map((d) => ({ day: d.day, checks: d.checks, good: d[p.id], averageMs: d[`${p.id}Ms`] ?? null })),
      })),
      incidents: bad.map((b) => ({
        at: b.at,
        until: b.open ? null : b.last,
        part: b.part,
        minutes: Math.max(5, Math.round((new Date(b.last).getTime() - new Date(b.at).getTime()) / 60_000) + 5),
      })) as Incident[],
    };
  }

  async facts(): Promise<SiteFacts> {
    const [[n], teams] = await Promise.all([
      this.db.query(
        `select (select coalesce(sum(last_seq), 0)::int from krikbuzz.matches) as balls,
          (select count(*)::int from krikbuzz.predictions) as predictions,
          (select count(*)::int from krikbuzz.chat where not hidden) as messages,
          (select coalesce(sum(case when mode = 'auto' then fixture else 1 end), 0)::int
            from krikbuzz.matches where not practice and listing = 'public') as matches`,
      ),
      // Teams that really are on here: the four in the demo, and any that has played a listed match.
      this.db.query(
        `select t.name, t.short, t.colour from krikbuzz.teams t
        where t.built_in or exists (
          select 1 from krikbuzz.matches m
          where t.id in (m.home_team, m.away_team) and m.listing = 'public' and not m.practice
            and not m.archived and m.last_seq > 0)
        order by t.created_at limit 12`,
      ),
    ]);
    return { ...n, teams, ai: providersReady() } as SiteFacts;
  }
}
