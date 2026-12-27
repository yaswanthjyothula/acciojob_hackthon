import "../../styles/company.css";
import type { SiteFacts } from "../../../shared/site.ts";
import { useLoad } from "../../lib/hooks.ts";
import { Link } from "../../ui/bits.tsx";
import { Icon } from "../../ui/icons.tsx";
import { COMPANY } from "../content/company.ts";
import { TEAM } from "../content/team.ts";
import { TryBand } from "../parts/TryBand.tsx";

const VALUES = [
  [
    "Never lose a ball",
    "If a fan's network drops, they get what they missed, in order. If the scorer's drops, their taps wait and then go out. Everything else is built on this.",
  ],
  [
    "Numbers come from the scorebook",
    "AI writes sentences here. It never writes a number. A line that doesn't match the book is thrown away before anyone reads it.",
  ],
  [
    "Build for the worst phone in the ground",
    "Big buttons, small downloads, and a page that still opens with no signal. It works with a thumb, a keyboard or a screen reader.",
  ],
  [
    "Say what isn't done",
    "If something is planned, the page says planned. If there's a number on this site, a test or the live system produced it.",
  ],
];

export default function About() {
  const { data } = useLoad<SiteFacts>("/site/facts");
  // A new site has no chat yet, and a row of zeros says nothing.
  const counts = data
    ? [
        { n: data.balls, what: "balls bowled and scored" },
        { n: data.predictions, what: "overs called by fans" },
        { n: data.messages, what: "chat messages this week" },
        { n: data.matches, what: "matches so far" },
      ].filter((c) => c.n)
    : [];
  return (
    <main id="content" className="about" tabIndex={-1}>
      <header className="kit-top">
        <div className="band">
          <div className="page-head">
            <h1>Nobody should have to ring the ground to ask the score</h1>
            <p className="lede">
              Our mission is to give any match, on any ground, the live coverage that only cricket on television gets.
            </p>
          </div>
        </div>
      </header>
      <section className="band story">
        <h2>How it started</h2>
        <div className="prose">
          <p>
            Krikbuzz Live began as an entry to the India AI Open, a building contest run by AccioJob in December 2026.
            The brief asked for a live cricket app: every fan sees a ball within a second, and a fan whose network drops
            misses nothing.
          </p>
          <p>
            The first version did that by midnight on 26 December. It also made something obvious. A fan's screen is
            only as good as the person scoring, and that person is usually standing in the sun with one hand free and
            one bar of signal.
          </p>
          <p>
            So the next version was for them: a desk that takes one tap for most balls, keeps going with no network, and
            lets them fix a mistake without a single fan losing their place. That's still the order we work in. The
            scorer first, and the crowd gets the benefit.
          </p>
          <p>
            <Link href="/changelog">Read what changed in each version</Link>, or{" "}
            <a href={COMPANY.repo}>look through the code</a>.
          </p>
        </div>
      </section>
      <section className="band values">
        <h2>What we hold to</h2>
        <ul>
          {VALUES.map(([title, text]) => (
            <li key={title}>
              <h3>{title}</h3>
              <p>{text}</p>
            </li>
          ))}
        </ul>
      </section>
      <section className="band team-part">
        <h2>Who's on the field</h2>
        <p className="lede">One person, and three teammates who don't sleep.</p>
        <ul className="team-cards">
          {TEAM.map((m) => (
            <li key={m.name}>
              <span className="face" aria-hidden="true">
                {m.photo ? <img src={m.photo} alt="" /> : m.icon ? <Icon name={m.icon} /> : m.name[0]!.toUpperCase()}
              </span>
              <h3>{m.name}</h3>
              <p className="face-role">{m.role}</p>
              <p>{m.text}</p>
              {m.link && (
                <a className="link" href={m.link.href}>
                  {m.link.label}
                </a>
              )}
            </li>
          ))}
        </ul>
        {counts.length > 0 && (
          <dl className="so-far">
            {counts.map(({ n, what }) => (
              <div key={what}>
                <dt>{what}</dt>
                <dd>{n.toLocaleString("en-IN")}</dd>
              </div>
            ))}
          </dl>
        )}
      </section>
      <TryBand
        title="Got a match coming up?"
        text="Score a practice match today and see how it feels. If you run a league or a college fest, write to us and we'll set up your teams together."
      />
    </main>
  );
}
