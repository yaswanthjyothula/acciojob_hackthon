import { autoCommentary } from "../../shared/auto-commentary.ts";
import { oversText, runRate, standing } from "../../shared/cricket.ts";
import type { DeskBall } from "../../shared/desk.ts";
import type {
  Ball,
  InningsCard,
  LeaderRow,
  MatchInfo,
  MatchStatus,
  Prediction,
  Score,
  Snapshot,
  SquadPlayer,
  Team,
} from "../../shared/types.ts";
import type { MatchData } from "../ai/lookups.ts";
import { plainSummary } from "../ai/summary.ts";
import type { Db, Row } from "../core/db.ts";
import { HttpError } from "../core/errors.ts";

/** Turns the database's ball into the public one: every ball always has a commentary line. */
export function toBall({ aiCommentary, commentaryBy, ...ball }: DeskBall): Ball {
  if (ball.type === "undo")
    return {
      ...ball,
      commentary: `Scorer's correction. ${ball.batting} are ${ball.score.runs}/${ball.score.wickets}.`,
      commentarySource: "auto",
    };
  return {
    ...ball,
    commentary: aiCommentary ?? autoCommentary(ball),
    commentarySource: aiCommentary ? commentaryBy : "auto",
  };
}

const score = (r: Row): Score => ({
  runs: r.runs ?? 0,
  wickets: r.wickets ?? 0,
  legalBalls: r.legal_balls ?? 0,
  overs: oversText(r.legal_balls ?? 0),
  runRate: runRate(r.runs ?? 0, r.legal_balls ?? 0),
  target: r.target ?? null,
});

const NOBODY: Team = { id: "", name: "To be decided", short: "TBD", colour: "#9aa0c3" };
const STATUS: Record<string, MatchStatus> = {
  scheduled: "scheduled",
  live: "live",
  innings_over: "break",
  match_over: "finished",
  finished: "finished",
};

/** Only what fans may see of a team. Never who created it. */
export const teamSql = (t: string) =>
  `case when ${t}.id is not null
    then jsonb_build_object('id', ${t}.id, 'name', ${t}.name, 'short', ${t}.short, 'colour', ${t}.colour) end`;

const INFO = `
  select m.*, i.runs, i.wickets, i.legal_balls, i.target,
    ${teamSql("h")} as home, ${teamSql("a")} as away, ${teamSql("bt")} as bat, ${teamSql("bw")} as bowl_team,
    ${teamSql("ft")} as first_team,
    jsonb_build_object('runs', f.runs, 'wickets', f.wickets, 'legal_balls', f.legal_balls) as first_score,
    n.innings as next_innings, n.started
  from krikbuzz.matches m
  left join krikbuzz.teams h on h.id = m.home_team left join krikbuzz.teams a on a.id = m.away_team
  left join krikbuzz.innings i on i.match_id = m.id and i.fixture = m.fixture and i.innings = m.innings
  left join krikbuzz.teams bt on bt.id = i.batting_team left join krikbuzz.teams bw on bw.id = i.bowling_team
  left join krikbuzz.innings f on f.match_id = m.id and f.fixture = m.fixture and f.innings = 1 and m.innings = 2
  left join krikbuzz.teams ft on ft.id = f.batting_team
  cross join lateral krikbuzz.next_over(m) n`;

function toInfo(m: Row): MatchInfo {
  const status: MatchStatus = m.mode === "auto" ? "live" : STATUS[m.phase]!; // the demo's breaks last one ball
  // The simulator has no home side, so the one that batted first stands in.
  const home: Team = m.home ?? (m.innings === 2 ? m.bowl_team : m.bat) ?? NOBODY;
  const away: Team = m.away ?? (m.innings === 2 ? m.bat : m.bowl_team) ?? NOBODY;
  const homeBats = !m.toss_winner || (m.toss_choice === "bat") === (m.toss_winner === m.home_team);
  return {
    id: m.id,
    title: m.title,
    venue: m.venue,
    status,
    fixture: m.fixture,
    seq: m.last_seq,
    overs: m.overs,
    mode: m.mode,
    practice: m.practice,
    startsAt: m.starts_at,
    home,
    away,
    toss: m.toss_winner ? { winner: m.toss_winner, choice: m.toss_choice } : null,
    innings: m.innings,
    batting: m.bat ?? (homeBats ? home : away),
    bowling: m.bowl_team ?? (homeBats ? away : home),
    score: score(m),
    result: m.result,
    first: m.first_team ? { team: m.first_team, score: score(m.first_score) } : null,
    ballIntervalMs: m.ball_interval_ms,
    nextOver: status !== "finished" && m.started < m.overs ? { innings: m.next_innings, over: m.started + 1 } : null,
  };
}

export const REPLAY_LIMIT = 3000;

export class Matches {
  constructor(private db: Db) {}

  async row(id: string) {
    const [m] = await this.db.query("select * from krikbuzz.matches where id = $1", [id]);
    if (!m) throw new HttpError(404, "There is no match with that id.");
    return m;
  }

  /**
   * Where a client's replay should begin. since=0 means "I have nothing", and the demo
   * never ends, so that client starts at the first ball of the current match. So does one
   * whose last ball is too old to replay. Everyone else gets every ball they missed.
   */
  async replayFrom(id: string, since: number) {
    const m = await this.row(id);
    if (since > 0 && since >= m.last_seq - REPLAY_LIMIT) return Math.min(since, m.last_seq);
    return Math.min(m.fixture_start_seq - 1, m.last_seq);
  }

  async ballsAfter(id: string, seq: number, limit = 500): Promise<Ball[]> {
    const rows = await this.db.query(
      "select krikbuzz.ball_json(b) as b from krikbuzz.balls b where match_id = $1 and seq > $2 order by seq limit $3",
      [id, seq, limit],
    );
    return rows.map((r) => toBall(r.b));
  }

  /** The demo first, then whatever is happening now, next and lately. Only what an admin has put on the public list. */
  async list(): Promise<{ matches: MatchInfo[]; results: Row[] }> {
    const [rows, results] = await Promise.all([
      this.db.query(`${INFO} where not m.archived and not m.practice and m.listing = 'public'
        order by m.id <> 'demo', array_position(array['live', 'innings_over', 'scheduled', 'finished'], m.phase),
          case when m.phase = 'finished' then -extract(epoch from coalesce(m.starts_at, m.created_at))
            else extract(epoch from coalesce(m.starts_at, m.created_at)) end
        limit 40`),
      this.db.query(`
        select i.fixture, i.result,
          a.name as first, a.short as "firstShort", f.runs as "firstRuns", f.wickets as "firstWickets",
          b.name as second, b.short as "secondShort", i.runs as "secondRuns", i.wickets as "secondWickets",
          a.colour as "firstColour", b.colour as "secondColour"
        from krikbuzz.innings i
        join krikbuzz.innings f on f.match_id = i.match_id and f.fixture = i.fixture and f.innings = 1
        join krikbuzz.teams a on a.id = f.batting_team join krikbuzz.teams b on b.id = i.batting_team
        where i.match_id = 'demo' and i.innings = 2 and i.done order by i.fixture desc limit 5`),
    ]);
    return { matches: rows.map(toInfo), results };
  }

  async info(id: string): Promise<MatchInfo> {
    const [m] = await this.db.query(`${INFO} where m.id = $1`, [id]);
    if (!m || m.archived) throw new HttpError(404, "There is no match with that id.");
    return toInfo(m);
  }

  async scorecard(id: string, fixture: number): Promise<InningsCard[]> {
    const at = [id, fixture];
    const [inns, bats, bowls, squads, extras] = await Promise.all([
      this.db.query(
        `select i.*, ${teamSql("a")} as bat, ${teamSql("b")} as bowl_team, s.headline, s.highlights, s.source
        from krikbuzz.innings i join krikbuzz.teams a on a.id = i.batting_team
        join krikbuzz.teams b on b.id = i.bowling_team
        left join krikbuzz.summaries s on s.match_id = i.match_id and s.fixture = i.fixture and s.innings = i.innings
        where i.match_id = $1 and i.fixture = $2 order by i.innings`,
        at,
      ),
      this.db.query(
        `select b.*, p.name from krikbuzz.batting b join krikbuzz.players p on p.id = b.player_id
        where match_id = $1 and fixture = $2 order by innings, position`,
        at,
      ),
      this.db.query(
        `select b.*, p.name from krikbuzz.bowling b join krikbuzz.players p on p.id = b.player_id
        where match_id = $1 and fixture = $2 order by innings, position`,
        at,
      ),
      this.db.query(
        `select t.team_id, s.player_id as id, p.name,
          coalesce(l.captain, false) as captain, coalesce(l.keeper, p.role = 'wk') as keeper
        from (select distinct batting_team as team_id from krikbuzz.innings where match_id = $1 and fixture = $2) t
        cross join lateral krikbuzz.side($1, t.team_id) s join krikbuzz.players p on p.id = s.player_id
        left join krikbuzz.lineups l on l.match_id = $1 and l.player_id = p.id order by s.spot`,
        at,
      ),
      this.db.query(
        `select innings, coalesce(sum(extras) filter (where extra_type = 'wide'), 0)::int as wides,
          (count(*) filter (where extra_type = 'noball'))::int as "noBalls",
          (coalesce(sum(extras) filter (where extra_type = 'bye'), 0)
            + coalesce(sum(extras - 1) filter (where extra_type = 'noball'), 0))::int as byes,
          coalesce(sum(extras) filter (where extra_type = 'legbye'), 0)::int as "legByes"
        from krikbuzz.balls where match_id = $1 and fixture = $2 and kind = 'ball' and not undone group by innings`,
        at,
      ),
    ]);
    const who = new Map(squads.map((p) => [p.id, p]));
    return inns.map((i) => {
      const batters = bats.filter((b) => b.innings === i.innings);
      const batted = new Set(batters.map((b) => b.player_id));
      const { innings: _, ...extrasBy } = extras.find((e) => e.innings === i.innings) ?? {
        innings: 0,
        wides: 0,
        noBalls: 0,
        byes: 0,
        legByes: 0,
      };
      const card: Omit<InningsCard, "summary"> = {
        innings: i.innings,
        batting: i.bat,
        bowling: i.bowl_team,
        score: score(i),
        extras: i.extras,
        extrasBy: extrasBy as InningsCard["extrasBy"],
        done: i.done,
        batters: batters.map((b) => ({
          id: b.player_id,
          name: b.name,
          runs: b.runs,
          balls: b.balls,
          fours: b.fours,
          sixes: b.sixes,
          strikeRate: b.balls ? Math.round((b.runs * 1000) / b.balls) / 10 : 0,
          out: b.out_text,
          ...(who.get(b.player_id)?.captain ? { captain: true } : {}),
          ...(who.get(b.player_id)?.keeper ? { keeper: true } : {}),
        })),
        bowlers: bowls
          .filter((b) => b.innings === i.innings)
          .map((b) => ({
            id: b.player_id,
            name: b.name,
            overs: oversText(b.legal_balls),
            legalBalls: b.legal_balls,
            runs: b.runs,
            wickets: b.wickets,
            wides: b.wides,
            noBalls: b.no_balls,
            maidens: b.maidens,
            economy: runRate(b.runs, b.legal_balls),
          })),
        yetToBat: squads.filter((p) => p.team_id === i.batting_team && !batted.has(p.id)).map((p) => p.name),
      };
      const written = i.headline && { headline: i.headline, highlights: i.highlights, source: i.source };
      return { ...card, summary: written || (i.done ? plainSummary(card, i.result) : null) };
    });
  }

  /** Both sides as picked for this match, in batting order. */
  async squads(id: string, teams: string[]): Promise<Record<string, SquadPlayer[]>> {
    const rows = await this.db.query(
      `select v.team, p.id, p.name, p.role, p.bowl_style as style,
        coalesce(l.captain, false) as captain, coalesce(l.keeper, p.role = 'wk') as keeper
      from unnest($2::text[]) v (team) cross join lateral krikbuzz.side($1, v.team) s
      join krikbuzz.players p on p.id = s.player_id
      left join krikbuzz.lineups l on l.match_id = $1 and l.player_id = p.id order by v.team, s.spot`,
      [id, teams],
    );
    return Object.fromEntries(
      teams.map((t) => [t, rows.filter((r) => r.team === t).map(({ team: _, ...p }) => p as SquadPlayer)]),
    );
  }

  async snapshot(id: string): Promise<Snapshot> {
    const match = await this.info(id);
    const [innings, recent, squads] = await Promise.all([
      this.scorecard(id, match.fixture),
      this.db.query(
        `select krikbuzz.ball_json(b) as b from krikbuzz.balls b
        where match_id = $1 and seq <= $2 and kind = 'ball' and not undone order by seq desc limit 60`,
        [id, match.seq],
      ),
      this.squads(id, [match.home.id, match.away.id]),
    ]);
    return {
      match,
      innings,
      balls: recent.reverse().map((r) => toBall(r.b)),
      squads,
      savedAt: new Date().toISOString(),
    };
  }

  /** One finished match of the demo. The next starts seconds later, so this is where the last scorecard stays open. */
  async past(id: string, fixture: number): Promise<Snapshot> {
    const known = Number.isInteger(fixture) && fixture > 0 && fixture < 2 ** 31;
    const [end] = known
      ? await this.db.query(
          "select result from krikbuzz.innings where match_id = $1 and fixture = $2 and innings = 2 and done",
          [id, fixture],
        )
      : [];
    if (!end) throw new HttpError(404, "There is no finished match with that number.");
    const [now, innings, balls] = await Promise.all([
      this.info(id),
      this.scorecard(id, fixture),
      this.db.query(
        `select krikbuzz.ball_json(b) as b from krikbuzz.balls b
        where match_id = $1 and fixture = $2 and kind = 'ball' and not undone order by seq`,
        [id, fixture],
      ),
    ]);
    const [first, second] = innings as [InningsCard, InningsCard];
    const match: MatchInfo = {
      ...now,
      fixture,
      status: "finished",
      seq: balls.at(-1)?.b.seq ?? 0,
      home: first.batting,
      away: first.bowling,
      toss: null,
      innings: 2,
      batting: second.batting,
      bowling: second.bowling,
      score: second.score,
      first: { team: first.batting, score: first.score },
      result: end.result,
      nextOver: null,
    };
    return { match, innings, balls: balls.map((r) => toBall(r.b)), squads: {}, savedAt: new Date().toISOString() };
  }

  /** Everything "Ask the match" is allowed to know. */
  async data(id: string): Promise<MatchData> {
    const [match, row] = await Promise.all([this.info(id), this.row(id)]);
    const [innings, balls, squads] = await Promise.all([
      this.scorecard(id, match.fixture),
      this.ballsAfter(id, row.fixture_start_seq - 1, 3000),
      this.squads(id, [match.home.id, match.away.id]),
    ]);
    return {
      match,
      innings,
      balls: standing(balls),
      squads: [match.home, match.away].flatMap((t) =>
        squads[t.id]!.map((p) => ({ name: p.name, team: t.name, captain: p.captain })),
      ),
    };
  }

  async leaderboard(id: string, scope: "match" | "all", me?: string) {
    const m = await this.row(id);
    const rows = await this.db.query<LeaderRow>(
      `
      with totals as (
        select p.user_id, u.name, sum(p.points)::int as points, count(*)::int as predictions,
          (count(*) filter (where p.points = 10))::int as exact, min(p.id) as first_id
        from krikbuzz.predictions p join krikbuzz.users u on u.id = p.user_id
        where p.match_id = $1 and p.status = 'scored' and ($2::int is null or p.fixture = $2)
        group by p.user_id, u.name),
      ranked as (select *, (rank() over (order by points desc))::int as rank,
        row_number() over (order by points desc, exact desc, first_id) as pos from totals)
      select rank, user_id as "userId", name, points, predictions, exact
      from ranked where pos <= 50 or user_id = $3::uuid order by pos`,
      [id, scope === "match" ? m.fixture : null, me ?? null],
    );
    return { leaderboard: rows, me: rows.find((r) => r.userId === me) ?? null, scope };
  }

  /** What a fan has done here, for their own page. */
  async history(user: string) {
    const [[stats], predictions] = await Promise.all([
      this.db.query(
        `select (count(*) filter (where status = 'scored'))::int as predictions,
          coalesce(sum(points), 0)::int as points,
          (count(*) filter (where points = 10))::int as exact, count(distinct (match_id, fixture))::int as matches
        from krikbuzz.predictions where user_id = $1`,
        [user],
      ),
      this.db.query(
        `select p.id, p.match_id as "matchId", m.title, t.short as team, p.innings, p.over_no as over,
          p.bucket, p.status, p.actual_runs as "actualRuns", p.points, p.created_at as at
        from krikbuzz.predictions p join krikbuzz.matches m on m.id = p.match_id
        left join krikbuzz.innings i on (i.match_id, i.fixture, i.innings) = (p.match_id, p.fixture, p.innings)
        left join krikbuzz.teams t on t.id = i.batting_team
        where p.user_id = $1 order by p.id desc limit 60`,
        [user],
      ),
    ]);
    return { stats, predictions };
  }

  async myPredictions(id: string, user: string): Promise<Prediction[]> {
    return this.db.query(
      `
      select p.fixture, p.innings, p.over_no as over, p.bucket, p.status, p.actual_runs as "actualRuns", p.points
      from krikbuzz.predictions p join krikbuzz.matches m on m.id = p.match_id
      where p.match_id = $1 and p.user_id = $2 and p.fixture >= m.fixture order by p.id desc limit 40`,
      [id, user],
    );
  }
}
