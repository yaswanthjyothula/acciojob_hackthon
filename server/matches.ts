import { autoCommentary } from "../shared/auto-commentary.ts";
import { oversText, runRate } from "../shared/cricket.ts";
import type { Ball, InningsCard, LeaderRow, MatchInfo, Prediction, Score, Snapshot, Team } from "../shared/types.ts";
import type { Db } from "./db.ts";
import { HttpError } from "./errors.ts";

/** Turns the database's ball into the public one: every ball always has a commentary line. */
export function toBall(raw: any): Ball {
  const { aiCommentary, ...ball } = raw;
  return { ...ball, commentary: aiCommentary ?? autoCommentary(ball), commentarySource: aiCommentary ? "ai" : "auto" };
}

const score = (r: any): Score => ({
  runs: r.runs, wickets: r.wickets, legalBalls: r.legal_balls, overs: oversText(r.legal_balls),
  runRate: runRate(r.runs, r.legal_balls), target: r.target,
});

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
      [id, seq, limit]);
    return rows.map((r) => toBall(r.b));
  }

  async list(): Promise<{ matches: MatchInfo[]; results: any[] }> {
    const ids = await this.db.query("select id from krikbuzz.matches order by id");
    const matches = await Promise.all(ids.map((r) => this.info(r.id)));
    const results = await this.db.query(`
      select i.fixture, i.result, a.name as first, a.short as "firstShort", f.runs as "firstRuns", f.wickets as "firstWickets",
        b.name as second, b.short as "secondShort", i.runs as "secondRuns", i.wickets as "secondWickets"
      from krikbuzz.innings i
      join krikbuzz.innings f on f.match_id = i.match_id and f.fixture = i.fixture and f.innings = 1
      join krikbuzz.teams a on a.id = f.batting_team join krikbuzz.teams b on b.id = i.batting_team
      where i.innings = 2 and i.done order by i.fixture desc limit 5`);
    return { matches, results };
  }

  async info(id: string): Promise<MatchInfo> {
    const [m] = await this.db.query(`
      select m.*, i.runs, i.wickets, i.legal_balls, i.target, to_jsonb(a) as bat, to_jsonb(b) as bowl_team,
        (krikbuzz.next_over(m)).innings as next_innings, (krikbuzz.next_over(m)).started as started
      from krikbuzz.matches m
      left join krikbuzz.innings i on i.match_id = m.id and i.fixture = m.fixture and i.innings = m.innings
      left join krikbuzz.teams a on a.id = i.batting_team left join krikbuzz.teams b on b.id = i.bowling_team
      where m.id = $1`, [id]);
    if (!m) throw new HttpError(404, "There is no match with that id.");
    const nobody: Team = { id: "", name: "To be decided", short: "TBD", colour: "#888888" };
    return {
      id: m.id, title: m.title, status: "live", fixture: m.fixture, seq: m.last_seq, overs: m.overs,
      innings: m.innings, batting: m.bat ?? nobody, bowling: m.bowl_team ?? nobody,
      score: score({ runs: m.runs ?? 0, wickets: m.wickets ?? 0, legal_balls: m.legal_balls ?? 0, target: m.target ?? null }),
      result: m.result, ballIntervalMs: m.ball_interval_ms,
      nextOver: m.started < m.overs ? { innings: m.next_innings, over: m.started + 1 } : null,
    };
  }

  async scorecard(id: string, fixture: number): Promise<InningsCard[]> {
    const at = [id, fixture];
    const [inns, bats, bowls, squads] = await Promise.all([
      this.db.query(`select i.*, to_jsonb(a) as bat, to_jsonb(b) as bowl_team, s.headline, s.highlights, s.source
        from krikbuzz.innings i join krikbuzz.teams a on a.id = i.batting_team join krikbuzz.teams b on b.id = i.bowling_team
        left join krikbuzz.summaries s on s.match_id = i.match_id and s.fixture = i.fixture and s.innings = i.innings
        where i.match_id = $1 and i.fixture = $2 order by i.innings`, at),
      this.db.query(`select b.*, p.name from krikbuzz.batting b join krikbuzz.players p on p.id = b.player_id
        where match_id = $1 and fixture = $2 order by innings, position`, at),
      this.db.query(`select b.*, p.name from krikbuzz.bowling b join krikbuzz.players p on p.id = b.player_id
        where match_id = $1 and fixture = $2 order by innings, position`, at),
      this.db.query("select id, team_id, name from krikbuzz.players order by bat_order"),
    ]);
    return inns.map((i) => {
      const batters = bats.filter((b) => b.innings === i.innings);
      const batted = new Set(batters.map((b) => b.player_id));
      return {
        innings: i.innings, batting: i.bat, bowling: i.bowl_team, score: score(i), extras: i.extras, done: i.done,
        batters: batters.map((b) => ({
          id: b.player_id, name: b.name, runs: b.runs, balls: b.balls, fours: b.fours, sixes: b.sixes,
          strikeRate: b.balls ? Math.round((b.runs * 1000) / b.balls) / 10 : 0, out: b.out_text,
        })),
        bowlers: bowls.filter((b) => b.innings === i.innings).map((b) => ({
          id: b.player_id, name: b.name, overs: oversText(b.legal_balls), legalBalls: b.legal_balls, runs: b.runs,
          wickets: b.wickets, wides: b.wides, noBalls: b.no_balls, economy: runRate(b.runs, b.legal_balls),
        })),
        yetToBat: squads.filter((p) => p.team_id === i.batting_team && !batted.has(p.id)).map((p) => p.name),
        summary: i.headline ? { headline: i.headline, highlights: i.highlights, source: i.source } : null,
      };
    });
  }

  async snapshot(id: string): Promise<Snapshot> {
    const match = await this.info(id);
    const [innings, recent] = await Promise.all([
      this.scorecard(id, match.fixture),
      this.db.query("select krikbuzz.ball_json(b) as b from krikbuzz.balls b where match_id = $1 and seq <= $2 order by seq desc limit 60", [id, match.seq]),
    ]);
    return { match, innings, balls: recent.reverse().map((r) => toBall(r.b)), savedAt: new Date().toISOString() };
  }

  async leaderboard(id: string, scope: "match" | "all", me?: string) {
    const m = await this.row(id);
    const rows = await this.db.query<LeaderRow>(`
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
      [id, scope === "match" ? m.fixture : null, me ?? null]);
    return { leaderboard: rows, me: rows.find((r) => r.userId === me) ?? null, scope };
  }

  async myPredictions(id: string, user: string): Promise<Prediction[]> {
    return this.db.query(`
      select p.fixture, p.innings, p.over_no as over, p.bucket, p.status, p.actual_runs as "actualRuns", p.points
      from krikbuzz.predictions p join krikbuzz.matches m on m.id = p.match_id
      where p.match_id = $1 and p.user_id = $2 and p.fixture >= m.fixture order by p.id desc limit 40`, [id, user]);
  }
}
