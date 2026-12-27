import { useState, type ReactNode } from "react";
import type { LeaderRow } from "../../../../shared/types.ts";
import { Ask } from "../../../fan/parts/Ask.tsx";
import { BallRow } from "../../../fan/parts/Feed.tsx";
import { PredictBox, usePredictions } from "../../../fan/parts/Predict.tsx";
import { useLoad } from "../../../lib/hooks.ts";
import type { LiveState } from "../../../lib/live.ts";
import { Link } from "../../../ui/bits.tsx";
import { Nets } from "./Nets.tsx";

function Watch({ live }: { live: LiveState }) {
  const big = live.balls
    .filter((b) => b.isWicket || b.runsBat >= 4)
    .slice(-4)
    .reverse();
  return (
    <>
      <ol className="feed">
        {big.map((b) => (
          <BallRow key={b.seq} ball={b} />
        ))}
      </ol>
      {!big.length && <p className="hint">The first boundary or wicket of the innings will land here.</p>}
      <Link href="/match/demo" className="btn primary">
        Watch it live
      </Link>
    </>
  );
}

function Call({ live }: { live: LiveState }) {
  const { mine, load } = usePredictions(live);
  const { data } = useLoad<{ leaderboard: LeaderRow[] }>("/matches/demo/leaderboard", 15_000);
  return (
    <>
      <PredictBox live={live} mine={mine} reload={load} />
      {!!data?.leaderboard.length && (
        <ol className="top-three">
          {data.leaderboard.slice(0, 3).map((r) => (
            <li key={r.userId}>
              <b className="num">{r.rank}</b>
              <span>{r.name}</span>
              <strong className="num">{r.points}</strong>
            </li>
          ))}
        </ol>
      )}
    </>
  );
}

/** Four things a fan does here. Opening one stretches its word, and what is inside works. */
export function Jobs({ live }: { live: LiveState }) {
  const [open, setOpen] = useState("watch");
  const jobs: { id: string; word: string; line: string; panel: ReactNode }[] = [
    {
      id: "watch",
      word: "Watch",
      line: "Every four, six and wicket, with a line of commentary written from the ball itself.",
      panel: <Watch live={live} />,
    },
    {
      id: "call",
      word: "Call",
      line: "Say how many runs the next over brings. Ten points for the right range, three for the one beside it.",
      panel: <Call live={live} />,
    },
    {
      id: "hit",
      word: "Hit",
      line: "Waiting for the next over? Face one yourself in the nets.",
      panel: <Nets live={live} />,
    },
    {
      id: "ask",
      word: "Ask",
      line: "Type it or say it. The answer comes from the scorebook, or you're told the book doesn't have it.",
      panel: <Ask matchId="demo" compact />,
    },
  ];
  return (
    <section className="jobs dark" aria-label="What you can do during a match">
      {jobs.map((j) => (
        <div key={j.id} className={`job ${open === j.id ? "is-open" : ""}`}>
          <h2>
            <button
              type="button"
              aria-expanded={open === j.id}
              aria-controls={`job-${j.id}`}
              onClick={() => setOpen(open === j.id ? "" : j.id)}
            >
              {j.word}
            </button>
          </h2>
          <div id={`job-${j.id}`} className="job-body" hidden={open !== j.id}>
            {open === j.id && (
              <>
                <p className="job-line">{j.line}</p>
                <div className="job-panel">{j.panel}</div>
              </>
            )}
          </div>
        </div>
      ))}
    </section>
  );
}
