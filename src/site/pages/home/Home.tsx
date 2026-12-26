import { useEffect, useMemo, useRef, useState } from "react";
import { chase } from "../../../shared/cricket.ts";
import { api } from "../../lib/api.ts";
import { useMedia, useTitle } from "../../lib/hooks.ts";
import { useLive } from "../../lib/live.ts";
import { Ground, type GroundHandle } from "../../three/Ground.tsx";
import type { View } from "../../three/stadium.ts";
import { Ask } from "../parts/Ask.tsx";
import { Account } from "../../ui/Auth.tsx";
import { Link, Mark, OverStrip, Plates, Wordmark } from "../../ui/bits.tsx";
import { PredictBox, usePredictions } from "../parts/Predict.tsx";

const STOPS: View[] = ["aerial", "arm", "top"];
interface Result { fixture: number; result: string; first: string; firstRuns: number; firstWickets: number; second: string; secondRuns: number; secondWickets: number }

/** One ground and three places to stand. Scrolling walks the camera from the stands to the bowler's end to the sky. */
export default function Landing() {
  const live = useLive("demo");
  const { mine, load } = usePredictions(live);
  const ground = useRef<GroundHandle>(null);
  const stops = useRef<HTMLDivElement>(null);
  const narrow = useMedia("(max-width: 860px)");
  const calm = useMedia("(prefers-reduced-motion: reduce)");
  const [results, setResults] = useState<Result[]>([]);
  useTitle("Krikbuzz Live: a cricket match you can talk to");
  const m = live.match, b = live.latest, c = m && chase(m.score, m.overs);
  const shots = useMemo(() => live.balls.filter((x) => x.innings === b?.innings), [live.balls, b?.innings]);

  function look() {
    const s = ground.current?.get(), el = stops.current;
    if (!s || !el) return;
    const at = Math.max(0, Math.min(STOPS.length - 1, -el.getBoundingClientRect().top / (el.offsetHeight / STOPS.length)));
    const i = Math.min(STOPS.length - 2, Math.floor(at)), part = Math.min(1, Math.max(0, (at - i - 0.12) / 0.76));
    s.setView(STOPS[i]!, STOPS[i + 1]!, calm ? Math.round(part) : part);
  }
  const frame = () => { const s = ground.current?.get(); s?.setShift(narrow ? 0 : 0.17, narrow ? -0.2 : 0); look(); };
  useEffect(() => { frame(); addEventListener("scroll", look, { passive: true }); return () => removeEventListener("scroll", look); }, [narrow, calm]);
  useEffect(() => { api("GET", "/matches").then((r) => setResults(r.results)).catch(() => {}); }, [m?.fixture]);

  return (
    <div className="landing">
      <a className="skip" href="#hero">Skip to content</a>
      <header className="top"><Wordmark /><nav aria-label="Main"><Account /><Link className="btn light" href="/match/demo">Open match</Link></nav></header>
      <main ref={stops} className="stops">
        <div className="stage"><Ground ref={ground} view="aerial" latest={live.status === "offline" ? null : b} shots={shots} batting={m?.batting.colour} bowling={m?.bowling.colour} onReady={frame} label="A 3D cricket ground at dusk, replaying each ball of the live match." /></div>
        <section id="hero" className="stop">
          <div className="words">
            <h1>A cricket match you can talk to</h1>
            <p>It's live right now. Watch each ball land, call the next over and ask the match anything.</p>
            {m && b ? (
              <div className="tin">
                <p className="tin-team">{m.batting.name}</p>
                <Plates text={`${m.score.runs}/${m.score.wickets}`} label={`${m.score.runs} for ${m.score.wickets}`} size="big" />
                <p className="tin-line">{m.score.overs} overs{c && !b.inningsDone ? `, needing ${c.need} off ${c.ballsLeft}` : `, against ${m.bowling.name}`}</p>
                <OverStrip balls={live.balls} />
                <p className="tin-ball"><Mark ball={b} /><span>{b.commentary}</span></p>
              </div>
            ) : <div className="tin"><p className="tin-line" role="status">{live.status === "offline" ? "The live score can't be reached. We'll keep trying." : "Getting the live score"}</p></div>}
            <Link className="btn primary big" href="/match/demo">Watch it live</Link>
          </div>
        </section>
        <section className="stop">
          <div className="words">
            <h2>Call the next over</h2>
            <p>Pick a range before the bowler starts. Once the first ball is bowled, the over is locked and the points are settled in front of everyone.</p>
            {m && <div className="sheet"><PredictBox live={live} mine={mine} reload={load} /></div>}
          </div>
        </section>
        <section className="stop">
          <div className="words">
            <h2>Ask the match</h2>
            <p>From up here you can see every scoring shot of this innings. Ask about any of it, by typing or out loud.</p>
            <ul className="wheel-key" aria-label="Shot colours"><li className="k6">Sixes</li><li className="k4">Fours</li><li className="k1">Ones, twos and threes</li></ul>
            <div className="sheet"><Ask matchId="demo" compact /></div>
            <small>Every number is looked up in the scorebook. If the answer isn't there, it says so.</small>
          </div>
        </section>
      </main>
      <section className="after" aria-label="More about the match">
        <div>
          <h2>Miss nothing</h2>
          <p>Go through a tunnel, close your laptop or switch networks. When you come back, every ball you missed arrives in order before the next live one. Install the app and the last scorecard stays with you offline, with an alert when a wicket falls.</p>
          <Link className="btn dark big" href="/match/demo">Open the match centre</Link>
        </div>
        <div>
          <h2>Latest results</h2>
          {results.length ? <ul className="results">{results.map((r) => <li key={r.fixture}><strong>{r.result}</strong><span>{r.first} {r.firstRuns}/{r.firstWickets}, {r.second} {r.secondRuns}/{r.secondWickets}</span></li>)}</ul>
            : <p>The first match is still being played. Its result will appear here.</p>}
        </div>
      </section>
      <footer><p>Teams and players are invented. The match runs day and night.</p></footer>
    </div>
  );
}
