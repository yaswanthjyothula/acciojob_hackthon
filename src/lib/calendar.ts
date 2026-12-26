interface Entry { title: string; about: string; at: string; minutes: number }

const stamp = (at: number) => new Date(at).toISOString().replace(/[-:]|\.\d{3}/g, "");
const plain = (text: string) => text.replace(/[\\;,]/g, "\\$&").replace(/\n/g, "\\n");

/** One entry in the format every calendar app reads (iCalendar, RFC 5545). */
export function calendarText({ title, about, at, minutes }: Entry, now = Date.now()) {
  const start = Date.parse(at);
  return ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Krikbuzz Live//Demo//EN", "BEGIN:VEVENT", `UID:demo-${stamp(start)}@krikbuzz.live`, `DTSTAMP:${stamp(now)}`,
    `DTSTART:${stamp(start)}`, `DTEND:${stamp(start + minutes * 60_000)}`, `SUMMARY:${plain(title)}`, `DESCRIPTION:${plain(about)}`, "END:VEVENT", "END:VCALENDAR", ""].join("\r\n");
}
