import type { League, LeagueResult, LeagueRow, LeagueSide } from "../../shared/site.ts";
import type { Team } from "../../shared/types.ts";
import type { Db } from "../core/db.ts";
import { teamSql } from "../fan/matches.ts";

/** Four sides, and everybody meets everybody twice. */
export const SEASON = 12;
type Played = Pick<LeagueResult, "first" | "second">;

/**
 * The points table: two for a win, one each for a tie, then net run rate. A side that is bowled
 * out is counted as having used all its overs, which is how every league does it.
 */
export function standings(teams: Team[], matches: Played[], overs: number): LeagueRow[] {
  const quota = overs * 6;
  const rows = teams.map((team) => {
    const row = { team, played: 0, won: 0, lost: 0, tied: 0, points: 0, rate: 0 };
    const [made, let_] = [
      { runs: 0, balls: 0 },
      { runs: 0, balls: 0 },
    ];
    for (const { first, second } of matches) {
      const mine = first.team.id === team.id ? first : second.team.id === team.id ? second : null;
      if (!mine) continue;
      const theirs = mine === first ? second : first;
      for (const [sum, side] of [
        [made, mine],
        [let_, theirs],
      ] as const) {
        sum.runs += side.runs;
        sum.balls += side.wickets >= 10 ? quota : side.balls;
      }
      row.played++;
      if (mine.runs > theirs.runs) row.won++;
      else if (mine.runs < theirs.runs) row.lost++;
      else row.tied++;
    }
    row.points = row.won * 2 + row.tied;
    const perOver = (x: typeof made) => (x.balls ? (x.runs * 6) / x.balls : 0);
    row.rate = Math.round((perOver(made) - perOver(let_)) * 1000) / 1000;
    return row;
  });
  return rows.sort((a, b) => b.points - a.points || b.rate - a.rate || a.team.name.localeCompare(b.team.name));
}

/** The demo's matches as a league: the table, who won last time, and what has been played. */
export async function league(db: Db): Promise<League> {
  const [[demo], teams] = await Promise.all([
    db.query("select fixture, overs from krikbuzz.matches where id = 'demo'"),
    db.query<{ team: Team }>(`select ${teamSql("t")} as team from krikbuzz.teams t where t.created_by is null`),
  ]);
  const now = Math.max(1, Math.ceil(demo!.fixture / SEASON));
  const rows = await db.query(
    `select i.fixture, i.result, n.started_at as at, s.headline, s.source, ${teamSql("a")} as a, ${teamSql("b")} as b,
      f.runs as a_runs, f.wickets as a_wickets, f.legal_balls as a_balls, i.runs as b_runs, i.wickets as b_wickets, i.legal_balls as b_balls
    from krikbuzz.innings i
    join krikbuzz.innings f on f.match_id = i.match_id and f.fixture = i.fixture and f.innings = 1
    join krikbuzz.teams a on a.id = f.batting_team join krikbuzz.teams b on b.id = i.batting_team
    left join krikbuzz.innings n on n.match_id = i.match_id and n.fixture = i.fixture + 1 and n.innings = 1
    left join krikbuzz.summaries s on s.match_id = i.match_id and s.fixture = i.fixture and s.innings = 2
    where i.match_id = 'demo' and i.innings = 2 and i.done and i.fixture > $1 order by i.fixture desc`,
    [Math.min((now - 3) * SEASON, demo!.fixture - 1 - 24)],
  );
  const all: LeagueResult[] = rows.map((r) => ({
    fixture: r.fixture,
    at: r.at,
    result: r.result,
    headline: r.source === "ai" ? r.headline : null,
    first: { team: r.a, runs: r.a_runs, wickets: r.a_wickets, balls: r.a_balls } as LeagueSide,
    second: { team: r.b, runs: r.b_runs, wickets: r.b_wickets, balls: r.b_balls } as LeagueSide,
  }));
  const sides = teams.map((t) => t.team);
  const of = (season: number) => all.filter((r) => Math.ceil(r.fixture / SEASON) === season);
  const table = (season: number) => standings(sides, of(season), demo!.overs);
  // A new season has nothing in its table for its first ten minutes, so the last one stays up until then.
  const season = !of(now).length && of(now - 1).length ? now - 1 : now;
  const played = of(season).length;
  const last = played === SEASON ? season : season - 1;
  return {
    season,
    played,
    of: SEASON,
    table: table(season),
    champion: of(last).length === SEASON ? { season: last, team: table(last)[0]!.team } : null,
    results: all.slice(0, 24),
  };
}
