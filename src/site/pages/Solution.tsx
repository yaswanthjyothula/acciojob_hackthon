import type { ReactNode } from "react";
import "../../styles/pages.css";
import { useLive, type LiveState } from "../../lib/live.ts";
import { useSession } from "../../lib/hooks.ts";
import { Link } from "../../ui/bits.tsx";
import { Icon } from "../../ui/icons.tsx";
import { MEASURED } from "../content/measured.ts";
import { SOLUTIONS } from "../content/solutions.ts";
import { TryBand } from "../parts/TryBand.tsx";
import { GroupChat } from "../previews/GroupChat.tsx";
import { SocketLog } from "../previews/SocketLog.tsx";
import { Stream } from "../previews/Stream.tsx";
import NotFound from "./NotFound.tsx";

/** What this reader would look at first. */
const SHOW: Record<string, (live: LiveState) => ReactNode> = {
  clubs: (l) => <GroupChat live={l} />,
  agencies: (l) => <Stream live={l} />,
  developers: (l) => <SocketLog live={l} />,
};

/** One page for each kind of customer. The words come from content/solutions.ts, so a new one needs no new code. */
export default function Solution({ slug }: { slug: string }) {
  const s = SOLUTIONS.find((x) => x.slug === slug);
  const live = useLive("demo");
  const session = useSession();
  if (!s) return <NotFound />;
  const cta = s.cta.href === "/signup" && session ? { label: "Open Studio", href: "/studio" } : s.cta;
  return (
    <main id="content" className="solution" tabIndex={-1}>
      <header className="kit-top">
        <div className="band sol-top">
          <div className="page-head">
            <p className="sol-who">
              {s.name}. {s.who}.
            </p>
            <h1>{s.headline}</h1>
            <p className="lede">{s.intro}</p>
            <div className="row">
              <Link className="btn primary big" href={cta.href}>
                {cta.label}
              </Link>
              <Link className="btn quiet big" href="/match/demo">
                Watch the live match
              </Link>
            </div>
          </div>
          <div className="sol-show">{SHOW[s.slug]?.(live)}</div>
        </div>
      </header>
      <section className="band sol-pain">
        <h2>{s.pain}</h2>
      </section>
      <section className="band sol-gets">
        <h2>What you get</h2>
        <ul>
          {s.benefits.map((b) => (
            <li key={b.title}>
              <Icon name={b.icon} />
              <h3>{b.title}</h3>
              <p>{b.text}</p>
            </li>
          ))}
        </ul>
      </section>
      <section className="sol-day">
        <div className="band">
          <h2>{s.slug === "developers" ? "Your first day with it" : "How a match day goes"}</h2>
          <ol>
            {s.day.map((d) => (
              <li key={d.when}>
                <h3>{d.when}</h3>
                <p>{d.what}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>
      <section className="band sol-proof">
        <h2>Measured, not promised</h2>
        <dl>
          {s.metrics
            .map((k) => MEASURED[k]!)
            .map((m) => (
              <div key={m.label}>
                <dt>{m.label}</dt>
                <dd>{m.value}</dd>
                <dd className="hint">{m.how}</dd>
              </div>
            ))}
        </dl>
      </section>
      <nav className="band sol-more" aria-label="Other solutions">
        <h2>Also made for</h2>
        <ul>
          {SOLUTIONS.filter((x) => x !== s).map((x) => (
            <li key={x.slug}>
              <Link href={`/solutions/${x.slug}`}>
                <Icon name={x.icon} />
                <span>
                  <strong>{x.name}</strong>
                  {x.about}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </nav>
      <TryBand
        {...(s.slug === "developers"
          ? {
              title: "Build something on a live match",
              text: "The demo match never stops, so there is always something to test against.",
            }
          : {})}
      />
    </main>
  );
}
