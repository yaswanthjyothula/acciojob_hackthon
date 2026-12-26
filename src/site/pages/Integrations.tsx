import { useState } from "react";
import "../../styles/pages.css";
import { Link, plural } from "../../ui/bits.tsx";
import { Icon } from "../../ui/icons.tsx";
import { CATEGORIES, INTEGRATIONS, type Category } from "../content/integrations.ts";

const ABOUT: Record<Category, string> = {
  Chat: "Tell a group",
  Automation: "Start something else",
  Broadcast: "Show it on screen",
  Data: "Keep the numbers",
  Developer: "Write your own",
};

/** Search and filter the things a match can be connected to. */
export default function Integrations() {
  const [text, setText] = useState("");
  const [kind, setKind] = useState<Category | null>(null);
  const term = text.trim().toLowerCase();
  const list = INTEGRATIONS.filter(
    (i) =>
      (!kind || i.category === kind) &&
      (!term ||
        [i.name, i.about, i.category, ...i.triggers.map((t) => t.name), ...i.actions.map((a) => a.name)]
          .join(" ")
          .toLowerCase()
          .includes(term)),
  );
  return (
    <main id="content" tabIndex={-1}>
      <header className="kit-top">
        <div className="band page-head">
          <h1>Send the match where your people already are</h1>
          <p className="lede">
            A wicket can post itself to Slack, a result can fill in a sheet, and the score can sit on your stream.
            Everything here works today, and most of it takes two minutes.
          </p>
        </div>
      </header>
      <div className="band finder">
        <div className="finder-bar">
          <label className="search">
            <Icon name="search" />
            <span className="sr">Search integrations</span>
            <input
              type="search"
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder="Search by app or event"
            />
          </label>
          <div className="chips" role="group" aria-label="Kind of integration">
            <button type="button" className="chip" aria-pressed={!kind} onClick={() => setKind(null)}>
              All
            </button>
            {CATEGORIES.map((c) => (
              <button
                key={c}
                type="button"
                className="chip"
                aria-pressed={kind === c}
                onClick={() => setKind(kind === c ? null : c)}
              >
                {c}
              </button>
            ))}
          </div>
        </div>
        <p className="hint" role="status">
          {kind ? `${ABOUT[kind]}. ` : ""}
          {plural(list.length, "integration")}
        </p>
        {list.length ? (
          <ul className="int-grid">
            {list.map((i) => (
              <li key={i.slug}>
                <Link href={`/integrations/${i.slug}`} className="int-card">
                  <span className="int-mark" style={{ background: i.colour }} aria-hidden="true">
                    {i.short}
                  </span>
                  <h2>{i.name}</h2>
                  <p>{i.about}</p>
                  <small>{i.category}</small>
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <p className="empty">
            Nothing here matches "{text}". Any app that can receive a webhook will work:{" "}
            <Link className="link" href="/integrations/webhooks">
              see how
            </Link>
            , or{" "}
            <Link className="link" href="/support">
              ask us to add it
            </Link>
            .
          </p>
        )}
      </div>
    </main>
  );
}
