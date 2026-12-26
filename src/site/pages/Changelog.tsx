import { useState } from "react";
import "../../styles/company.css";
import { Link } from "../../ui/bits.tsx";
import { COMPANY } from "../content/company.ts";
import { RELEASES, type ChangeKind } from "../content/changelog.ts";

const KINDS: ChangeKind[] = ["New", "Improved", "Fixed"];
const day = (at: string) =>
  new Date(at).toLocaleDateString("en-IN", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "Asia/Kolkata",
  });
const time = (at: string) =>
  new Date(at).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" });

/** Every release, newest first. */
export default function Changelog() {
  const [only, setOnly] = useState<ChangeKind | null>(null);
  const shown = RELEASES.map((r) => ({ ...r, changes: r.changes.filter(([kind]) => !only || kind === only) })).filter(
    (r) => r.changes.length,
  );
  return (
    <main id="content" className="band changes" tabIndex={-1}>
      <header className="page-head">
        <h1>Changelog</h1>
        <p className="lede">
          What's new, what got better and what was broken. The{" "}
          <a className="link" href={`${COMPANY.repo}/commits`}>
            public history
          </a>{" "}
          has every step in between.
        </p>
        <div className="chips" role="group" aria-label="Show only">
          {KINDS.map((k) => (
            <button
              key={k}
              type="button"
              className="chip"
              aria-pressed={only === k}
              onClick={() => setOnly(only === k ? null : k)}
            >
              <span className={`kind-dot ${k.toLowerCase()}`} />
              {k}
            </button>
          ))}
        </div>
      </header>
      <ol className="releases">
        {shown.map((r) => (
          <li key={r.version} id={`v${r.version.replaceAll(".", "-")}`}>
            <div className="release-when">
              <h2>
                <a href={`#v${r.version.replaceAll(".", "-")}`}>{r.version}</a>
              </h2>
              <time dateTime={r.at}>
                {day(r.at)}
                <span>{time(r.at)}</span>
              </time>
            </div>
            <div className="release-what">
              <h3>{r.title}</h3>
              <p className="muted">{r.about}</p>
              <ul>
                {r.changes.map(([kind, text]) => (
                  <li key={text}>
                    <span className={`kind ${kind.toLowerCase()}`}>{kind}</span>
                    <p>{text}</p>
                  </li>
                ))}
              </ul>
            </div>
          </li>
        ))}
      </ol>
      <p className="note">
        Want these by email?{" "}
        <Link className="link" href="/unsubscribe">
          Choose what you get
        </Link>
        .
      </p>
    </main>
  );
}
