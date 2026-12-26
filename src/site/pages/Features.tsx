import { lazy, Suspense, useEffect, useRef, type ReactNode } from "react";
import "../../styles/fan.css";
import "../../styles/pages.css";
import { Ask } from "../../fan/parts/Ask.tsx";
import { PredictBox, usePredictions } from "../../fan/parts/Predict.tsx";
import { OverChart } from "../../fan/match/Charts.tsx";
import { useLive, type LiveState } from "../../lib/live.ts";
import { Ground } from "../../three/Ground.tsx";
import { Link } from "../../ui/bits.tsx";
import { Icon } from "../../ui/icons.tsx";
import { Near } from "../../ui/Near.tsx";
import { JOBS, type Feature } from "../content/features.ts";
import { HOOK_SAMPLE } from "../content/samples.ts";
import { useReading } from "../layout/OnThisPage.tsx";
import { CodeBlock } from "../parts/CodeBlock.tsx";
import { TryBand } from "../parts/TryBand.tsx";
import { Correction } from "../previews/Correction.tsx";
import { Notice } from "../previews/Notice.tsx";
import { Paste } from "../previews/Paste.tsx";
import { Roles } from "../previews/Roles.tsx";
import { Signal } from "../previews/Signal.tsx";
import { SocketLog } from "../previews/SocketLog.tsx";
import { Stream } from "../previews/Stream.tsx";
import { Tape } from "../previews/Tape.tsx";

const TryPad = lazy(() => import("./home/TryPad.tsx"));

function Preview({ id, live }: { id: Feature["id"]; live: LiveState }) {
  const { mine, load } = usePredictions(live);
  const at = live.latest?.innings;
  const views: Record<Feature["id"], () => ReactNode> = {
    tape: () => <Tape live={live} />,
    notice: () => <Notice live={live} />,
    signal: () => <Signal />,
    fix: () => <Correction />,
    paste: () => <Paste />,
    stream: () => <Stream live={live} />,
    socket: () => <SocketLog live={live} />,
    ground: () => (
      <div className="screen ground-screen">
        <Ground
          view="broadcast"
          match={live.match}
          latest={live.latest}
          label="3D replay of the last ball in the demo match"
        />
      </div>
    ),
    chart: () => (
      <div className="screen">
        {live.match && <OverChart balls={live.balls.filter((b) => b.innings === at)} overs={live.match.overs} />}
      </div>
    ),
    call: () => (
      <div className="screen">
        <PredictBox live={live} mine={mine} reload={load} />
      </div>
    ),
    ask: () => (
      <div className="screen">
        <Ask matchId="demo" compact />
      </div>
    ),
    chat: () => (
      <div className="screen">
        <ul className="messages mod-show">
          <li className="msg">
            <strong>Meera</strong>That cover drive! Again please
          </li>
          <li className="msg">
            <strong>Joseph</strong>Terrible review. What were they looking at
          </li>
          <li className="msg is-held">
            <strong>Not sent</strong>That message looks abusive, so it wasn't sent. Reword it and try again.
          </li>
          <li className="msg">
            <strong>Farida</strong>This over goes for 11 or more, I'm telling you
          </li>
        </ul>
      </div>
    ),
    pad: () => (
      <Suspense fallback={null}>
        <TryPad live={live} />
      </Suspense>
    ),
    roles: () => (
      <div className="screen">
        <Roles />
      </div>
    ),
    hooks: () => <CodeBlock code={HOOK_SAMPLE} />,
  };
  return views[id]();
}

/** One job after another, and in each one the words and a working piece of the product take turns on the left. */
export default function Features() {
  const live = useLive("demo");
  const here = useReading(JOBS.map((j) => j.id));
  const bar = useRef<HTMLUListElement>(null);
  // On a phone the names don't all fit, so the current one is kept in sight.
  useEffect(() => {
    const now = bar.current?.querySelector<HTMLElement>("[aria-current]");
    if (now) bar.current!.scrollTo({ left: now.offsetLeft - 24, behavior: "smooth" });
  }, [here]);
  return (
    <main id="content" className="features" tabIndex={-1}>
      <header className="kit-top">
        <div className="band page-head">
          <h1>From the first ball to the family group, without a phone call</h1>
          <p className="lede">
            Five jobs come with every match. Here is how each one gets done. The previews are the product itself,
            running on a live match, so use them.
          </p>
        </div>
      </header>
      <nav className="job-nav" aria-label="Jobs">
        <ul className="scroll-x" ref={bar}>
          {JOBS.map((j) => (
            <li key={j.id}>
              <a href={`#${j.id}`} aria-current={here === j.id ? "true" : undefined}>
                {j.name}
              </a>
            </li>
          ))}
        </ul>
      </nav>
      {JOBS.map((job) => (
        <section key={job.id} id={job.id} className="job-section">
          <div className="band">
            <h2>{job.title}</h2>
            {job.features.map((f) => (
              <article key={f.id} className={`feature ${f.id === "pad" ? "is-wide" : ""}`}>
                <div className="feature-words">
                  <h3>{f.title}</h3>
                  <p>{f.text}</p>
                  <ul className="ticks">
                    {f.bullets.map((b) => (
                      <li key={b}>
                        <Icon name="check" />
                        {b}
                      </li>
                    ))}
                  </ul>
                  {f.link && (
                    <Link className="btn quiet" href={f.link.href}>
                      {f.link.label}
                    </Link>
                  )}
                </div>
                <div className={`frame ${f.id === "pad" ? "is-plain" : ""}`}>
                  <Near height={320}>
                    <Preview id={f.id} live={live} />
                  </Near>
                </div>
              </article>
            ))}
          </div>
        </section>
      ))}
      <TryBand />
    </main>
  );
}
