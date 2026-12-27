import { calendarFile } from "./ical.ts";
import type { Snapshot } from "../../shared/types.ts";
import type { Db } from "../core/db.ts";

/** Text files that other apps read on their own: a spreadsheet formula and a calendar subscription. */
const cell = (v: unknown) => {
  const t = v == null ? "" : String(v);
  return `"${(/^[=+@-]/.test(t) && Number.isNaN(Number(t)) ? `'${t}` : t).replace(/"/g, '""')}"`;
};

export function scorecardCsv({ innings }: Snapshot) {
  const rows: unknown[][] = [
    [
      "innings",
      "team",
      "kind",
      "player",
      "out",
      "runs",
      "balls",
      "fours",
      "sixes",
      "strike_rate",
      "overs",
      "maidens",
      "wickets",
      "economy",
    ],
  ];
  for (const c of innings) {
    for (const b of c.batters)
      rows.push([
        c.innings,
        c.batting.name,
        "batting",
        b.name,
        b.out ?? "not out",
        b.runs,
        b.balls,
        b.fours,
        b.sixes,
        b.strikeRate,
      ]);
    for (const b of c.bowlers)
      rows.push([
        c.innings,
        c.bowling.name,
        "bowling",
        b.name,
        "",
        b.runs,
        "",
        "",
        "",
        "",
        b.overs,
        b.maidens,
        b.wickets,
        b.economy,
      ]);
    rows.push([
      c.innings,
      c.batting.name,
      "total",
      "",
      `${c.score.wickets} wickets`,
      c.score.runs,
      "",
      "",
      "",
      "",
      c.score.overs,
    ]);
  }
  return rows.map((r) => r.map(cell).join(",")).join("\r\n");
}

/** Every listed match with a date, for a calendar app that keeps itself up to date. */
export async function calendar(db: Db, site: string) {
  const rows =
    await db.query(`select m.id, m.title, m.venue, m.overs, m.starts_at, m.created_at, h.name as home, a.name as away from krikbuzz.matches m
    join krikbuzz.teams h on h.id = m.home_team join krikbuzz.teams a on a.id = m.away_team
    where m.starts_at > now() - interval '30 days' and not m.practice and m.listing = 'public' and not m.archived order by m.starts_at limit 200`);
  const entries = rows.map((m) => ({
    id: `${m.id}@${new URL(site).host}`,
    title: m.title,
    about: `${m.home} v ${m.away}. Follow it live: ${site}/match/${m.id}`,
    place: m.venue || undefined,
    url: `${site}/match/${m.id}`,
    start: m.starts_at,
    minutes: m.overs * 9 + 20,
    made: m.created_at, // an innings takes about four and a half minutes an over, and there are two
  }));
  return calendarFile(entries, ["X-WR-CALNAME:Krikbuzz Live", "REFRESH-INTERVAL;VALUE=DURATION:PT1H"]);
}
