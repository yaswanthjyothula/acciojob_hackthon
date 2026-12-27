import "../../styles/company.css";
import type { SiteStatus, StatusPart } from "../../../shared/site.ts";
import { useLoad, useNow } from "../../lib/hooks.ts";
import { agoText, Bones, dateText, Link, whenText } from "../../ui/bits.tsx";
import { summary } from "../layout/Footer.tsx";

const TARGET = 99.9;
const DAYS = 60;
const NOW = { ok: "Working", slow: "Slow", down: "Not answering", unknown: "Not checked yet" };
/** Rounded down, so 99.97% never turns into 100%. */
const share = (good: number, checks: number) => Math.floor((good / checks) * 10_000) / 100;
const tone = (good: number, checks: number) =>
  !checks
    ? ""
    : good === checks
      ? "ok"
      : share(good, checks) >= TARGET
        ? "near"
        : share(good, checks) >= 95
          ? "warn"
          : "down";

/** One bar for each of the last 60 days. */
function Bars({ part }: { part: StatusPart }) {
  const byDay = new Map(part.days.map((d) => [d.day, d]));
  const checks = part.days.reduce((n, d) => n + d.checks, 0);
  const good = part.days.reduce((n, d) => n + d.good, 0);
  const up = checks ? share(good, checks) : null;
  const days = Array.from({ length: DAYS }, (_, i) =>
    new Date(Date.now() - (DAYS - 1 - i) * 86_400_000).toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" }),
  );
  return (
    <li>
      <div className="part-top">
        <span className={`light ${part.now}`} />
        <h2>{part.name}</h2>
        <span className="part-now">
          {NOW[part.now]}
          {part.ms !== null && part.now !== "unknown" && <small> in {part.ms} ms</small>}
        </span>
      </div>
      <p className="muted">{part.about}</p>
      <div className="bars" aria-hidden="true">
        {days.map((day) => {
          const d = byDay.get(day);
          return (
            <span
              key={day}
              className={d ? tone(d.good, d.checks) : ""}
              title={
                d
                  ? `${dateText(day)}: ${share(d.good, d.checks)}% of ${d.checks} checks`
                  : `${dateText(day)}: not measured`
              }
            />
          );
        })}
      </div>
      <p className="part-foot">
        <span>{DAYS} days ago</span>
        <strong>{up === null ? "No checks yet" : `${up}% up, target ${TARGET}%`}</strong>
        <span>Today</span>
      </p>
    </li>
  );
}

/** Measured from outside, by the site's public address, every five minutes. */
export default function Status() {
  const { data, error, reload } = useLoad<SiteStatus>("/site/status", 60_000);
  const now = useNow(20_000);
  const all = data && summary(data);
  const down = data?.parts.some((p) => p.now === "down");
  const light = all?.ok ? "ok" : down ? "down" : all || error ? "warn" : "";
  return (
    <main id="content" className="status-page" tabIndex={-1}>
      <header className={`status-banner ${light}`}>
        <div className="band">
          <h1>{all ? all.text : error ? "We can't reach the checks" : "Checking"}</h1>
          <p>
            {data ? (
              `Last checked ${agoText(data.checkedAt, now)}. A check runs every five minutes.`
            ) : error ? (
              <>
                {error.message}{" "}
                <button type="button" className="btn quiet small" onClick={() => void reload()}>
                  Try again
                </button>
              </>
            ) : (
              "Asking each part how it is."
            )}
          </p>
        </div>
      </header>
      <div className="band">
        {!data ? (
          !error && <Bones n={8} />
        ) : (
          <ul className="parts">
            {data.parts.map((p) => (
              <Bars key={p.id} part={p} />
            ))}
          </ul>
        )}
        {data?.since && (
          <p className="hint">Measured since {dateText(data.since, true)}. Grey days are from before that.</p>
        )}
        <section className="incidents">
          <h2>Past incidents</h2>
          {!data ? null : data.incidents.length ? (
            <ol className="rows">
              {data.incidents.map((i) => (
                <li key={i.part + i.at}>
                  <span>
                    <strong>
                      {i.part} {i.until ? "stopped answering" : "isn't answering"}
                    </strong>
                    <small>{whenText(i.at)}</small>
                  </span>
                  <span className={`badge ${i.until ? "good" : "bad"}`}>
                    {i.until ? `Fixed after ${i.minutes} min` : `${i.minutes} min so far`}
                  </span>
                </li>
              ))}
            </ol>
          ) : (
            <p className="empty">
              None in the time we've been measuring. A part that misses two checks in a row is listed here by itself.
            </p>
          )}
        </section>
        <section className="how-measured prose">
          <h2>How this is measured</h2>
          <p>
            The database starts each check on a timer and writes it down first. The site then has 45 seconds to fetch
            its own home page and API over the internet, as a visitor would, and to report back. If the whole site is
            down nobody reports, and that gap counts as a failure.
          </p>
          <p>
            Seeing something this page doesn't show? <Link href="/support">Tell us</Link>.
          </p>
        </section>
      </div>
    </main>
  );
}
