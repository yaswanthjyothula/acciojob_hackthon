import type { Activity, DataOverview, DataTable, Health, Overview } from "../../shared/studio.ts";
import type { User } from "../../shared/types.ts";
import { dailyCalls } from "../ai/commentary.ts";
import { providersReady } from "../ai/llm.ts";
import { answersToday } from "../ai/meter.ts";
import { poolUrl, type Db } from "../core/db.ts";
import { HttpError } from "../core/errors.ts";
import { isGuest, OPEN_MATCHES, publicName, TEST_LOGINS } from "./access.ts";
import type { StudioMatches } from "./matches.ts";
import { mask } from "./people.ts";

/** Read-only pages: what is happening, where every piece of data is kept, and whether it all works. */

interface Kept {
  label: string;
  about: string;
  keep: string;
  at?: string;
  show: Record<string, string>;
}

const FOREVER = "Until the match is deleted";
const DEMO = "Demo: 36 hours. Other matches: until deleted";

/** Only the columns named here can ever be shown. Password hashes, keys and push addresses are not among them. */
const TABLES: Record<string, Kept> = {
  balls: {
    label: "Balls",
    about: "Every delivery and correction, in order. The scorecard, replay and AI all start here.",
    keep: DEMO,
    at: "bowled_at",
    show: {
      Match: "match_id",
      Seq: "seq",
      Kind: "kind",
      Over: "(over_no - 1) || '.' || ball_no",
      Batter: "striker_name",
      Bowler: "bowler_name",
      Runs: "runs_bat + extras",
      Wicket: "wicket_kind",
      Score: "score_runs || '/' || score_wickets",
      At: "bowled_at",
    },
  },
  matches: {
    label: "Matches",
    about: "One row per match: who is playing and exactly where play stands.",
    keep: FOREVER,
    at: "created_at",
    show: {
      Id: "id",
      Title: "title",
      Venue: "venue",
      Scored: "case mode when 'auto' then 'by the simulator' else 'by hand' end",
      State: "phase",
      Overs: "overs",
      "Last ball": "last_seq",
      Created: "created_at",
    },
  },
  innings: {
    label: "Innings",
    about: "Totals, targets and results.",
    keep: FOREVER,
    at: "started_at",
    show: {
      Match: "match_id",
      Number: "innings",
      Batting: "batting_team",
      Runs: "runs",
      Wickets: "wickets",
      Balls: "legal_balls",
      Extras: "extras",
      Target: "target",
      Result: "result",
      Started: "started_at",
    },
  },
  batting: {
    label: "Batting cards",
    about: "Each batter's innings, updated in the same transaction as the ball.",
    keep: "Demo: 7 days. Other matches: until deleted",
    show: {
      Match: "match_id",
      Innings: "innings",
      Position: "position",
      Player: "player_id",
      Runs: "runs",
      Balls: "balls",
      Fours: "fours",
      Sixes: "sixes",
      Out: "out_text",
    },
  },
  bowling: {
    label: "Bowling figures",
    about: "Each bowler's figures, updated in the same transaction as the ball.",
    keep: "Demo: 7 days. Other matches: until deleted",
    show: {
      Match: "match_id",
      Innings: "innings",
      Player: "player_id",
      Balls: "legal_balls",
      Maidens: "maidens",
      Runs: "runs",
      Wickets: "wickets",
      Wides: "wides",
      "No-balls": "no_balls",
    },
  },
  teams: {
    label: "Teams",
    about: "Names and kit colours. The whole site is painted from these.",
    keep: "Until the team is deleted",
    at: "created_at",
    show: { Id: "id", Name: "name", Short: "short", Colour: "colour", Created: "created_at" },
  },
  players: {
    label: "Players",
    about: "Squads. A player who leaves is retired, so old scorecards keep their name.",
    keep: "Until the team is deleted",
    show: { Id: "id", Team: "team_id", Name: "name", Role: "role", Bowls: "bowl_style", Active: "active" },
  },
  lineups: {
    label: "Sides",
    about: "Who was picked for each match, with captain and keeper.",
    keep: FOREVER,
    show: {
      Match: "match_id",
      Team: "team_id",
      Player: "player_id",
      Position: "position",
      Captain: "captain",
      Keeper: "keeper",
    },
  },
  users: {
    label: "Accounts",
    about: "Fans, admins and the owner. Passwords are stored only as scrypt hashes.",
    keep: "Until the person deletes their account",
    at: "created_at",
    show: { Name: "name", Email: "email", Role: "role", Joined: "created_at" },
  },
  predictions: {
    label: "Predictions",
    about: "One per fan per over. The database itself refuses a second one.",
    keep: "Until the account or the match is deleted",
    at: "created_at",
    show: {
      Match: "match_id",
      Innings: "innings",
      Over: "over_no",
      Call: "bucket",
      State: "status",
      Runs: "actual_runs",
      Points: "points",
      Made: "created_at",
    },
  },
  chat: {
    label: "Chat",
    about: "Messages that passed moderation.",
    keep: "7 days",
    at: "created_at",
    show: { Match: "match_id", Name: "user_name", Message: "text", Hidden: "hidden", Sent: "created_at" },
  },
  chat_blocked: {
    label: "Blocked messages",
    about: "What moderation stopped, and whether the word rules or the AI caught it.",
    keep: "7 days",
    at: "at",
    show: { Match: "match_id", Name: "user_name", Message: "text", "Caught by": "caught_by", At: "at" },
  },
  summaries: {
    label: "Innings summaries",
    about: "The headline and three highlights written at each break.",
    keep: FOREVER,
    at: "claimed_at",
    show: { Match: "match_id", Innings: "innings", Headline: "headline", "Written by": "source", At: "claimed_at" },
  },
  ask_log: {
    label: "Questions asked",
    about: "What fans asked the match, without their names.",
    keep: "14 days",
    at: "at",
    show: { Match: "match_id", Question: "question", Answer: "answer", Refused: "refused", At: "at" },
  },
  ai_stats: {
    label: "AI usage",
    about: "Calls, failures and rejected lines, counted by the hour.",
    keep: "14 days",
    at: "hour",
    show: { Hour: "hour", Feature: "feature", Calls: "calls", Failed: "failed", Rejected: "rejected" },
  },
  audit: {
    label: "Activity log",
    about: "Who changed what in Studio.",
    keep: "90 days",
    at: "at",
    show: { Who: "user_name", Action: "action", Match: "match_id", Detail: "detail", At: "at" },
  },
  push_subscriptions: {
    label: "Wicket alerts",
    about: "Browsers that asked to be told about wickets. Addresses are never shown.",
    keep: "Until that match ends",
    at: "created_at",
    show: { Match: "match_id", "Turned on": "created_at" },
  },
  requests: {
    label: "Requests",
    about: "Questions, reports and forgotten passwords from the public pages. Answer them in the Inbox.",
    keep: "180 days",
    at: "at",
    show: { Kind: "kind", Done: "done", Sent: "at" },
  },
  email_choices: {
    label: "Email choices",
    about: "Who asked for which emails. No row means no emails.",
    keep: "Until they change it",
    at: "at",
    show: { Product: "product", Changelog: "changelog", Changed: "at" },
  },
  api_keys: {
    label: "API keys",
    about: "Only a hash of each key is stored, and even that is never shown.",
    keep: "Until revoked",
    at: "created_at",
    show: { "Starts with": "start", Made: "created_at", "Last used": "used_at" },
  },
  hooks: {
    label: "Connections",
    about: "Where events are sent. Addresses and secrets are never shown.",
    keep: "Until disconnected",
    at: "created_at",
    show: { Kind: "kind", Match: "match_id", Events: "array_to_string(events, ', ')", Made: "created_at" },
  },
  deliveries: {
    label: "Deliveries",
    about: "Each event sent to another app, and what came back.",
    keep: "14 days",
    at: "at",
    show: { Event: "event", Match: "match_id", State: "state", Tries: "tries", Answer: "code", At: "at" },
  },
  checks: {
    label: "Status checks",
    about: "One row every five minutes. The status page is drawn from these.",
    keep: "90 days",
    at: "at",
    show: { At: "at", "Web ms": "web_ms", "API ms": "api_ms", "Database ms": "db_ms", Feed: "feed", Webhooks: "hooks" },
  },
  presence: {
    label: "Who is watching",
    about: "Open connections on each server, refreshed every 10 seconds.",
    keep: "1 hour",
    at: "at",
    show: { Match: "match_id", Fans: "fans", At: "at" },
  },
  announcements: {
    label: "Announcements",
    about: "What was just sent to everyone watching, for a server that couldn't hear it.",
    keep: "5 minutes",
    at: "at",
    show: { Kind: "event->>'k'", At: "at" },
  },
};

/** Which rows the public test admin may read: matches anybody could find, and what was done with a test login. */
function openRows(name: string): string {
  const teams = `(select t.id from krikbuzz.teams t where t.built_in or t.created_by in ${TEST_LOGINS}
    or exists (select 1 from krikbuzz.matches m where t.id in (m.home_team, m.away_team) and m.id in ${OPEN_MATCHES}))`;
  if (name === "matches") return `id in ${OPEN_MATCHES}`;
  if (name === "teams") return `id in ${teams}`;
  if (name === "players") return `team_id in ${teams}`;
  if (name === "audit") return `user_id in ${TEST_LOGINS}`;
  return "Match" in TABLES[name]!.show ? `match_id in ${OPEN_MATCHES}` : "true";
}

/** Counts a table's rows from the last 24 hours. */
const lastDay = (table: string, at: string, which = "true") =>
  `(select count(*)::int from krikbuzz.${table} where ${at} > now() - interval '24 hours' and ${which})`;

function store() {
  const url = poolUrl();
  if (!url) return { store: "Postgres, in memory on this computer", region: null };
  const host = new URL(url).hostname;
  return {
    store: host.includes("supabase") ? "Supabase Postgres" : "Postgres",
    region: host.match(/\b[a-z]{2}-[a-z]+-\d\b/)?.[0] ?? null,
  };
}

export class Insight {
  constructor(
    private db: Db,
    private matches: StudioMatches,
  ) {}

  private async watching() {
    const [r] = await this.db.query(
      `select coalesce(sum(fans), 0)::int as fans, count(distinct instance)::int as instances
      from krikbuzz.presence where at > now() - interval '30 seconds'`,
    );
    return r as { fans: number; instances: number };
  }

  async activity(user: User, before = Number.MAX_SAFE_INTEGER, match: string | null = null, limit = 50) {
    const others = user.role === "fan" ? "false" : isGuest(user) ? `a.user_id in ${TEST_LOGINS}` : "true";
    const rows = await this.db.query(
      `select a.id, a.at, a.user_name as who, a.action, a.match_id as "matchId", m.title as match, a.detail
      from krikbuzz.audit a left join krikbuzz.matches m on m.id = a.match_id
      where a.id < $1 and ($2::text is null or a.match_id = $2) and (a.user_id = $4 or ${others})
      order by a.id desc limit $3`,
      [before, match, limit, user.id],
    );
    return rows as Activity[];
  }

  async overview(user: User): Promise<Overview> {
    const [matches, watching, [today], activity] = await Promise.all([
      this.matches.list(user, { only: "now" }),
      this.watching(),
      this.db.query(
        `select ${lastDay("balls", "bowled_at", "kind = 'ball'")} as balls,
          ${lastDay("balls", "bowled_at", "kind = 'ball' and scored_by is not null")} as scored,
          ${lastDay("predictions", "created_at")} as predictions,
          ${lastDay("chat", "created_at")} as messages,
          ${lastDay("chat_blocked", "at")} as blocked,
          ${lastDay("ask_log", "at")} as questions,
          ${lastDay("users", "created_at")} as accounts`,
      ),
      this.activity(user, undefined, null, 8),
    ]);
    // Numbers about the whole site are for the people who run it.
    if (user.role === "fan")
      return { matches, watching: matches.reduce((n, m) => n + m.watching, 0), today: null, activity };
    return { matches, watching: watching.fans, today: today as Overview["today"], activity };
  }

  async data(): Promise<DataOverview> {
    const names = Object.keys(TABLES);
    const measured = names.map((n) => {
      const { at } = TABLES[n]!;
      return `select '${n}' as name, count(*)::int as rows, ${at ? `max(${at})` : "null::timestamptz"} as last,
        pg_total_relation_size('krikbuzz.${n}')::bigint as bytes from krikbuzz.${n}`;
    });
    const rows = await this.db.query(measured.join(" union all "));
    const tables: DataTable[] = names.map((n) => {
      const r = rows.find((x) => x.name === n)!;
      const { label, about, keep } = TABLES[n]!;
      return { name: n, label, about, keep, rows: r.rows, bytes: Number(r.bytes), last: r.last };
    });
    return { ...store(), schema: "krikbuzz", bytes: tables.reduce((n, t) => n + t.bytes, 0), tables };
  }

  async rows(user: User, name: string) {
    if (!Object.hasOwn(TABLES, name)) throw new HttpError(404, "There is no such table.");
    const t = TABLES[name]!;
    const guest = isGuest(user);
    const show = guest && name === "users" ? { ...t.show, Name: publicName("users") } : t.show;
    const columns = Object.keys(show);
    const shown = columns.map((c) => `${show[c]} as "${c}"`).join(", ");
    const allowed = guest ? openRows(name) : "true";
    const newest = t.at ? `${t.at} desc nulls last` : "1";
    const rows = await this.db.query(
      `select ${shown} from krikbuzz.${name} where ${allowed} order by ${newest} limit 25`,
    );
    return {
      ...t,
      show: undefined,
      name,
      columns,
      rows: name === "users" && user.role !== "owner" ? rows.map((r) => ({ ...r, Email: mask(r.Email) })) : rows,
    };
  }

  async health(user: User): Promise<Health> {
    const [watching, [beat], features, questions, today, [written]] = await Promise.all([
      this.watching(),
      // The gap between each demo ball and the one before it, over the last ten minutes.
      this.db.query(
        `with gaps as (
          select bowled_at, extract(epoch from bowled_at - lag(bowled_at) over (order by seq)) * 1000 as gap
          from krikbuzz.balls where match_id = 'demo' and bowled_at > now() - interval '10 minutes')
        select (extract(epoch from clock_timestamp() - max(bowled_at)) * 1000)::int as "lastBallMs",
          avg(gap)::int as "averageMs", max(gap)::int as "longestMs"
        from gaps`,
      ),
      this.db.query(
        `select feature, sum(calls)::int as calls, sum(failed)::int as failed, sum(rejected)::int as rejected,
          coalesce(sum(ms) / nullif(sum(calls), 0), 0)::int as "averageMs"
        from krikbuzz.ai_stats where hour > now() - interval '24 hours' group by feature order by feature`,
      ),
      this.db.query(
        `select id, at, match_id as "matchId", question, answer, refused, source, ms from krikbuzz.ask_log
        where ${isGuest(user) ? `match_id in ${OPEN_MATCHES}` : "true"} order by id desc limit 30`,
      ),
      answersToday(this.db, "commentary"),
      this.db.query(
        `select count(*)::int as balls,
          count(*) filter (where commentary is not null and commentary_source = 'ai')::int as ai
        from (
          select * from krikbuzz.balls where match_id = 'demo' and kind = 'ball' order by seq desc limit 100) latest`,
      ),
    ]);
    return {
      store: store().store,
      bus: process.env.REDIS_URL ? "Redis pub/sub" : "Postgres",
      instances: watching.instances,
      watching: watching.fans,
      beat: beat as Health["beat"],
      ai: {
        providers: providersReady(),
        features: features as Health["ai"]["features"],
        written: written as Health["ai"]["written"],
        today,
        allowed: dailyCalls(),
      },
      questions: questions as Health["questions"],
    };
  }
}
