/**
 * Calendar files in the format every calendar app reads (iCalendar, RFC 5545).
 * The server writes the fixture list with it, and the demo page the booking.
 */
type When = string | number | Date;
export interface CalendarEntry {
  id: string;
  title: string;
  about: string;
  start: When;
  minutes: number;
  made: When;
  place?: string;
  url?: string;
}

const stamp = (at: When) => new Date(at).toISOString().replace(/[-:]|\.\d+/g, "");
const plain = (text: string) => text.replace(/[\\;,]/g, "\\$&").replace(/\r?\n/g, "\\n");
const bytes = (text: string) => new TextEncoder().encode(text).length;

/** Lines longer than 75 bytes carry on in the next one, after a space. */
function fold(line: string) {
  const out: string[] = [];
  let now = "";
  for (const ch of line) {
    if (bytes(now + ch) > (out.length ? 74 : 75)) {
      out.push(now);
      now = "";
    }
    now += ch;
  }
  return [...out, now].join("\r\n ");
}

export function calendarFile(entries: CalendarEntry[], about: string[] = []) {
  const events = entries.flatMap((e) => [
    "BEGIN:VEVENT",
    `UID:${e.id}`,
    `DTSTAMP:${stamp(e.made)}`,
    `DTSTART:${stamp(e.start)}`,
    `DTEND:${stamp(new Date(e.start).getTime() + e.minutes * 60_000)}`,
    `SUMMARY:${plain(e.title)}`,
    `DESCRIPTION:${plain(e.about)}`,
    ...(e.place ? [`LOCATION:${plain(e.place)}`] : []),
    ...(e.url ? [`URL:${e.url}`] : []),
    "END:VEVENT",
  ]);
  return ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Krikbuzz Live//EN", ...about, ...events, "END:VCALENDAR", ""]
    .map(fold)
    .join("\r\n");
}
