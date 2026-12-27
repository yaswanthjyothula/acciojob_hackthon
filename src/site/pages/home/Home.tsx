import { lazy, Suspense } from "react";
import "../../../styles/fan.css";
import "../../../styles/home.css";
import type { SiteFacts } from "../../../../shared/site.ts";
import { useLoad, useSession } from "../../../lib/hooks.ts";
import { useLive } from "../../../lib/live.ts";
import { Crest, Link, plural } from "../../../ui/bits.tsx";
import { Headline } from "../../../ui/Headline.tsx";
import { Icon, type IconName } from "../../../ui/icons.tsx";
import { Near } from "../../../ui/Near.tsx";
import { Jobs } from "./Jobs.tsx";
import { MatchCards } from "./MatchCards.tsx";
import { Stage } from "./Stage.tsx";

const TryPad = lazy(() => import("./TryPad.tsx"));

/** The problem on the left of each arrow, and what happens instead. */
const FIXES: { icon: IconName; before: string; title: string; after: string }[] = [
  {
    icon: "bolt",
    before: "The group chat hears about the wicket two overs later.",
    title: "One tap reaches everyone",
    after: "The scorer taps 4. It is saved, numbered and on every fan's screen in under a second.",
  },
  {
    icon: "pulse",
    before: "The train enters a tunnel and you lose the over that mattered.",
    title: "You get back what you missed",
    after:
      "Your phone remembers the last ball it saw and asks for the rest. They arrive in order, before the next live one.",
  },
  {
    icon: "undo",
    before: "Someone rubs out a run, and nobody agrees on the total.",
    title: "Corrections stay in the book",
    after:
      "A ball can be taken back but never erased. Every screen corrects itself, and the log says who did it and when.",
  },
];

export default function Home() {
  const live = useLive("demo");
  const session = useSession();
  const { data: facts } = useLoad<SiteFacts>("/site/facts", 60_000);

  return (
    <main id="content" className="home" tabIndex={-1}>
      <Stage live={live} />

      <section className="proof" aria-label="On Krikbuzz Live now">
        <p>
          {facts && facts.balls > 100 ? (
            <>
              <strong className="num">{plural(facts.balls, "ball")}</strong> scored
              {facts.predictions > 0 && (
                <>
                  {" "}
                  and <strong className="num">{plural(facts.predictions, "over")}</strong> called by fans
                </>
              )}{" "}
              so far. Teams playing here:
            </>
          ) : (
            "Teams playing here:"
          )}
        </p>
        <ul>
          {(facts?.teams ?? [live.match?.home, live.match?.away].filter((t) => !!t)).slice(0, 8).map((t) => (
            <li key={t.name}>
              <Crest team={t} />
              <span>{t.name}</span>
            </li>
          ))}
        </ul>
      </section>

      <Jobs live={live} />

      <section className="band fixes">
        <h2>What goes wrong on match day, and what happens here instead</h2>
        <ol className="trio">
          {FIXES.map((f) => (
            <li key={f.title}>
              <p className="before">{f.before}</p>
              <div className="after">
                <Icon name={f.icon} />
                <h3>{f.title}</h3>
                <p>{f.after}</p>
              </div>
            </li>
          ))}
        </ol>
      </section>

      <section className="try" id="try">
        <div className="band">
          <h2>Score an over. No account needed.</h2>
          <p className="lede">This is the real scoring pad from Studio. Tap a ball and watch what a fan sees.</p>
          <Near height={620}>
            <Suspense fallback={<div style={{ minHeight: 620 }} />}>
              <TryPad live={live} />
            </Suspense>
          </Near>
        </div>
      </section>

      <MatchCards />

      <section className="last-call">
        <div className="band">
          <Headline as="h2" lines={["Your match", "could be live", "in five minutes"]} />
          <p className="lede">
            Paste two team lists, pick who won the toss, and share the link. It's free, and it works on the phone you
            already have.
          </p>
          <div className="row">
            {session ? (
              <Link href="/studio" className="btn primary big">
                Open Studio
              </Link>
            ) : (
              <Link href="/signup" className="btn primary big">
                Sign up free
              </Link>
            )}
            <Link href="/match/demo" className="btn quiet big">
              Watch the demo
            </Link>
          </div>
        </div>
      </section>
    </main>
  );
}
