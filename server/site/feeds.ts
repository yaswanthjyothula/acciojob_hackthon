import type { Snapshot } from "../../shared/types.ts";
import { toCsv } from "../core/csv.ts";
import type { Db } from "../core/db.ts";
import { calendarFile } from "./ical.ts";

/** Text files that other apps read on their own: a spreadsheet formula and a calendar subscription. */
const COLUMNS = "innings,team,kind,player,out,runs,balls,fours,sixes,strike_rate,overs,maidens,wickets,economy";

/** One line for each batter, each bowler and each total. */
export function scorecardCsv(snapshot: Snapshot) {
  const rows: Record<string, unknown>[] = [];
  for (const { innings, batting, bowling, batters, bowlers, score } of snapshot.innings) {
    for (const b of batters)
      rows.push({
        ...b,
        innings,
        team: batting.name,
        kind: "batting",
        player: b.name,
        out: b.out ?? "not out",
        strike_rate: b.strikeRate,
      });
    for (const b of bowlers) rows.push({ ...b, innings, team: bowling.name, kind: "bowling", player: b.name });
    const out = `${score.wickets} wickets`;
    rows.push({ innings, team: batting.name, kind: "total", out, runs: score.runs, overs: score.overs });
  }
  return toCsv(COLUMNS, rows);
}

/** Every listed match with a date, for a calendar app that keeps itself up to date. */
export async function calendar(db: Db, site: string) {
  const rows = await db.query(
    `select m.id, m.title, m.venue, m.overs, m.starts_at, m.created_at, h.name as home, a.name as away
    from krikbuzz.matches m
    join krikbuzz.teams h on h.id = m.home_team join krikbuzz.teams a on a.id = m.away_team
    where m.starts_at > now() - interval '30 days' and not m.practice and m.listing = 'public' and not m.archived
    order by m.starts_at limit 200`,
  );
  const entries = rows.map((m) => ({
    id: `${m.id}@${new URL(site).host}`,
    title: m.title,
    about: `${m.home} v ${m.away}. Follow it live: ${site}/match/${m.id}`,
    place: m.venue || undefined,
    url: `${site}/match/${m.id}`,
    start: m.starts_at,
    minutes: m.overs * 9 + 20, // an innings takes about four and a half minutes an over, and there are two
    made: m.created_at,
  }));
  return calendarFile(entries, ["X-WR-CALNAME:Krikbuzz Live", "REFRESH-INTERVAL;VALUE=DURATION:PT1H"]);
}
