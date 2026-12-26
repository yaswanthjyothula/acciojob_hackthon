import type { Snapshot } from "../../shared/types.ts";
import type { Db } from "../core/db.ts";

/** Text files that other apps read on their own: a spreadsheet formula and a calendar subscription. */
const cell = (v: unknown) => { const t = v == null ? "" : String(v); return `"${(/^[=+@-]/.test(t) && Number.isNaN(Number(t)) ? `'${t}` : t).replace(/"/g, '""')}"`; };

export function scorecardCsv({ innings }: Snapshot) {
  const rows: unknown[][] = [["innings", "team", "kind", "player", "out", "runs", "balls", "fours", "sixes", "strike_rate", "overs", "maidens", "wickets", "economy"]];
  for (const c of innings) {
    for (const b of c.batters) rows.push([c.innings, c.batting.name, "batting", b.name, b.out ?? "not out", b.runs, b.balls, b.fours, b.sixes, b.strikeRate]);
    for (const b of c.bowlers) rows.push([c.innings, c.bowling.name, "bowling", b.name, "", b.runs, "", "", "", "", b.overs, b.maidens, b.wickets, b.economy]);
    rows.push([c.innings, c.batting.name, "total", "", `${c.score.wickets} wickets`, c.score.runs, "", "", "", "", c.score.overs]);
  }
  return rows.map((r) => r.map(cell).join(",")).join("\r\n");
}

const stamp = (d: string | Date) => new Date(d).toISOString().replace(/[-:]|\.\d+/g, "");
const safe = (s: string) => s.replace(/[\\;,]/g, (c) => `\\${c}`).replace(/\r?\n/g, "\\n");
/** Lines longer than 75 bytes are folded, as the format asks. */
const fold = (line: string) => { const out: string[] = []; let now = ""; for (const ch of line) { if (Buffer.byteLength(now + ch) > (out.length ? 74 : 75)) { out.push(now); now = ""; } now += ch; } return [...out, now].join("\r\n "); };

export async function calendar(db: Db, site: string) {
  const rows = await db.query(`select m.id, m.title, m.venue, m.overs, m.starts_at, m.created_at, h.name as home, a.name as away from krikbuzz.matches m
    join krikbuzz.teams h on h.id = m.home_team join krikbuzz.teams a on a.id = m.away_team
    where m.starts_at > now() - interval '30 days' and not m.practice and not m.archived order by m.starts_at limit 200`);
  const host = new URL(site).host;
  const events = rows.flatMap((m) => ["BEGIN:VEVENT", `UID:${m.id}@${host}`, `DTSTAMP:${stamp(m.created_at)}`, `DTSTART:${stamp(m.starts_at)}`,
    // An innings takes about four and a half minutes an over, and there are two.
    `DTEND:${stamp(new Date(new Date(m.starts_at).getTime() + (m.overs * 9 + 20) * 60_000))}`, `SUMMARY:${safe(m.title)}`, `DESCRIPTION:${safe(`${m.home} v ${m.away}. Follow it live: ${site}/match/${m.id}`)}`,
    ...(m.venue ? [`LOCATION:${safe(m.venue)}`] : []), `URL:${site}/match/${m.id}`, "END:VEVENT"]);
  return ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Krikbuzz Live//Matches//EN", "X-WR-CALNAME:Krikbuzz Live", "REFRESH-INTERVAL;VALUE=DURATION:PT1H", ...events, "END:VCALENDAR", ""].map(fold).join("\r\n");
}
