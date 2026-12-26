import { useMemo, useState } from "react";
import { timeText } from "../../ui/bits.tsx";
import { Icon } from "../../ui/icons.tsx";

const dayOf = (at: string | Date) => new Date(at).toDateString();
export const longDay = (at: string | Date) =>
  new Date(at).toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "long" });
const WEEK = [
  ["M", "Monday"],
  ["T", "Tuesday"],
  ["W", "Wednesday"],
  ["T", "Thursday"],
  ["F", "Friday"],
  ["S", "Saturday"],
  ["S", "Sunday"],
] as const;

/** A calendar with the free days in colour, and the free times of the day you pick. Everything is in the visitor's own time zone. */
export function SlotPicker({ free, value, onPick }: { free: string[]; value: string; onPick(slot: string): void }) {
  const days = useMemo(() => {
    const by = new Map<string, string[]>();
    for (const at of free) by.set(dayOf(at), [...(by.get(dayOf(at)) ?? []), at]);
    return by;
  }, [free]);
  const first = new Date(free[0]!);
  const last = new Date(free.at(-1)!);
  const [picked, setPicked] = useState(dayOf(first));
  const [month, setMonth] = useState(new Date(first.getFullYear(), first.getMonth(), 1));
  const move = (by: number) => setMonth(new Date(month.getFullYear(), month.getMonth() + by, 1));
  const blanks = (month.getDay() + 6) % 7;
  const length = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate();
  const times = days.get(picked) ?? [];
  const name = month.toLocaleDateString("en-IN", { month: "long", year: "numeric" });
  return (
    <div className="slot-picker">
      <div className="slot-month" role="group" aria-label={name}>
        <div className="slot-top">
          <strong aria-live="polite">{name}</strong>
          <button
            type="button"
            className="icon-btn"
            aria-label="Previous month"
            disabled={month <= first}
            onClick={() => move(-1)}
          >
            <Icon name="back" />
          </button>
          <button
            type="button"
            className="icon-btn"
            aria-label="Next month"
            disabled={new Date(month.getFullYear(), month.getMonth() + 1, 1) > last}
            onClick={() => move(1)}
          >
            <Icon name="next" />
          </button>
        </div>
        <div className="slot-days">
          {WEEK.map(([letter, full]) => (
            <abbr key={full} title={full}>
              {letter}
            </abbr>
          ))}
          {Array.from({ length: blanks }, (_, i) => (
            <span key={`blank${i}`} />
          ))}
          {Array.from({ length }, (_, i) => {
            const at = new Date(month.getFullYear(), month.getMonth(), i + 1);
            const key = dayOf(at);
            const open = days.get(key)?.length ?? 0;
            return open ? (
              <button
                key={key}
                type="button"
                aria-pressed={key === picked}
                aria-label={`${longDay(at)}, ${open} free`}
                onClick={() => setPicked(key)}
              >
                {i + 1}
              </button>
            ) : (
              <span key={key}>{i + 1}</span>
            );
          })}
        </div>
      </div>
      <fieldset className="slot-times">
        <legend>{times[0] ? longDay(times[0]) : "Pick a day"}</legend>
        <div>
          {times.map((at) => (
            <button key={at} type="button" className="chip" aria-pressed={at === value} onClick={() => onPick(at)}>
              {timeText(at)}
            </button>
          ))}
        </div>
      </fieldset>
      <p className="hint">
        Times are in your time zone,{" "}
        {Intl.DateTimeFormat().resolvedOptions().timeZone.replace("Calcutta", "Kolkata").replace(/_/g, " ")}.
      </p>
    </div>
  );
}
