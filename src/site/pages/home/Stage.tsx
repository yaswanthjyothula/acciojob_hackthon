import { useCallback, useEffect, useRef, useState } from "react";
import { chase, oversText } from "../../../../shared/cricket.ts";
import { useMedia, useSession } from "../../../lib/hooks.ts";
import { liveMatch, type LiveState } from "../../../lib/live.ts";
import { Ground, type GroundHandle } from "../../../three/Ground.tsx";
import { Bones, Crest, Link, OverStrip, plural } from "../../../ui/bits.tsx";
import { Headline } from "../../../ui/Headline.tsx";
import { Icon } from "../../../ui/icons.tsx";
import { BallRow } from "../../../fan/parts/Feed.tsx";

const CUT = 8000;

/** Lets a visitor lose their connection on purpose, because "you never miss a ball" is easy to say. */
function Plug({ live }: { live: LiveState }) {
  const [pulled, setPulled] = useState(false);
  const off = live.status !== "live";
  const back = live.caughtUp; // pulling the plug clears it, so it is the catch-up of this cut
  const cut = pulled && !back;
  const pull = () => {
    liveMatch("demo").cut(CUT);
    setPulled(true);
  };
  return (
    <div className={`plug ${cut && off ? "is-off" : ""}`}>
      <p role="status">
        {cut && off ? (
          <>
            <strong>You're offline.</strong> The match is carrying on without you.
          </>
        ) : back ? (
          <>
            <strong>{plural(back.count, "missed ball")} came back, in order.</strong> Nothing was skipped.
          </>
        ) : (
          <>
            <strong>Don't take our word for it.</strong> Cut your connection and see what happens.
          </>
        )}
      </p>
      <button type="button" className="btn quiet" disabled={off} onClick={pull}>
        {cut && off ? "Reconnecting soon" : back ? "Cut it again" : "Cut it for 8 seconds"}
      </button>
      {cut && off && <i style={{ animationDuration: `${CUT}ms` }} />}
    </div>
  );
}

/** The match centre in small: the real one, not a picture of it. */
function LiveCard({ live }: { live: LiveState }) {
  const m = live.match;
  const card = live.innings.at(-1);
  const c = m && chase(m.score, m.overs);
  if (!m)
    return (
      <div className="live-card">
        <Bones n={7} />
      </div>
    );
  const at = live.latest && live.latest.innings === m.innings ? live.latest : null;
  const in2 = card?.batters.filter((b) => !b.out && (b.id === at?.batter.id || b.id === at?.nonStriker.id)) ?? [];
  const bowling = card?.bowlers.find((b) => b.id === at?.bowler.id);
  return (
    <section className="live-card" aria-label="The match being played now">
      <div className="lc-score">
        <p className="lc-team">
          <Crest team={m.batting} />
          <span>
            <strong>{m.batting.name}</strong>
            <small>
              {m.innings === 2 && m.first
                ? `Chasing ${m.first.score.runs + 1}`
                : `Batting first against ${m.bowling.name}`}
            </small>
          </span>
        </p>
        <p className="lc-total num">
          <b>
            {m.score.runs}
            <i>/</i>
            {m.score.wickets}
          </b>
          <small>{oversText(m.score.legalBalls)} overs</small>
        </p>
        <p className="lc-need">
          {m.result ??
            (c && c.need
              ? `${plural(c.need, "run")} needed off ${plural(c.ballsLeft, "ball")}`
              : `Scoring at ${m.score.runRate.toFixed(2)} an over`)}
        </p>
        <OverStrip balls={live.balls} />
        <dl className="lc-in">
          {in2.map((b) => (
            <div key={b.id}>
              <dt>
                {b.name}
                {b.id === at?.batter.id && <span className="sr"> is facing</span>}
              </dt>
              <dd className="num">
                <b>{b.runs}</b> {b.balls}
              </dd>
            </div>
          ))}
          {bowling && (
            <div className="lc-bowl">
              <dt>{bowling.name}</dt>
              <dd className="num">
                <b>
                  {bowling.wickets}/{bowling.runs}
                </b>{" "}
                {bowling.overs}
              </dd>
            </div>
          )}
        </dl>
      </div>
      <div className="lc-feed">
        <ol className="feed">
          {live.balls
            .slice(-4)
            .reverse()
            .map((b) => (
              <BallRow key={b.seq} ball={b} />
            ))}
        </ol>
        <Plug live={live} />
      </div>
      <Link href="/match/demo" className="lc-open">
        Open the match centre
        <Icon name="next" />
      </Link>
    </section>
  );
}

/** The first screen. The ground replays each ball of a match that never stops, and the words answer it. */
export function Stage({ live }: { live: LiveState }) {
  const wide = useMedia("(min-width: 960px)");
  const session = useSession();
  const ground = useRef<GroundHandle>(null);
  const stage = useRef<HTMLDivElement>(null);
  const words = useRef<HTMLDivElement>(null);
  const [beat, setBeat] = useState(0);
  const [flat, setFlat] = useState(false);
  const seen = useRef(0);
  const b = live.latest;
  const place = useCallback(() => {
    const s = ground.current?.get();
    const box = words.current;
    if (!s || !box) return;
    if (wide) s.beside(box.offsetLeft + box.offsetWidth);
    else s.below(box.offsetTop + box.offsetHeight + 14);
  }, [wide]);
  useEffect(() => {
    const watch = new ResizeObserver(place);
    watch.observe(stage.current!);
    return () => watch.disconnect();
  }, [place]);
  const seq = b?.seq;
  const big = !!b && (b.isWicket || b.runsBat >= 4);
  useEffect(() => {
    if (!seq) return;
    const first = !seen.current;
    seen.current = seq;
    if (first || !big) return;
    const t = setTimeout(() => setBeat((n) => n + 1), 1900); // when the ball lands, not when it is bowled
    return () => clearTimeout(t);
  }, [seq, big]);

  return (
    <section className="stage">
      <div ref={stage} className="stage-top">
        <Ground
          ref={ground}
          view="model"
          match={live.match}
          latest={b}
          onReady={place}
          onFlat={() => setFlat(true)}
          label={
            live.match
              ? `A 3D model of the ground, replaying each ball of ${live.match.batting.name} against ${live.match.bowling.name}`
              : "A 3D model of a cricket ground"
          }
        />
        <div ref={words} className="stage-words">
          <Headline
            lines={["Every fan,", "every ball,", "in a second"]}
            beat={beat}
            onTouch={() => ground.current?.get()?.cheer(6)}
          />
          <p className="stage-sub">
            Krikbuzz Live turns one scorer's phone into a live match centre for everyone who couldn't be at the ground.
          </p>
          <div className="row">
            {session ? (
              <Link href="/match/demo" className="btn primary big">
                Watch live
              </Link>
            ) : (
              <Link href="/signup" className="btn primary big">
                Sign up free
              </Link>
            )}
            {session ? (
              <Link href="/studio" className="btn quiet big">
                Score a match
              </Link>
            ) : (
              <Link href="/match/demo" className="btn quiet big">
                Watch the demo
              </Link>
            )}
          </div>
        </div>
        {!flat && (
          <div className="turners">
            <button
              type="button"
              className="icon-btn"
              aria-label="Turn the ground left"
              onClick={() => ground.current?.get()?.turn(0.7)}
            >
              <Icon name="back" />
            </button>
            <button
              type="button"
              className="icon-btn"
              aria-label="Turn the ground right"
              onClick={() => ground.current?.get()?.turn(-0.7)}
            >
              <Icon name="next" />
            </button>
          </div>
        )}
      </div>
      <LiveCard live={live} />
    </section>
  );
}
