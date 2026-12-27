import { useMemo, useState } from "react";
import type { Ball } from "../../../shared/types.ts";
import type { LiveState } from "../../lib/live.ts";
import { plural } from "../../ui/bits.tsx";
import { BallRow } from "../parts/Feed.tsx";

interface Over {
  key: string;
  innings: number;
  over: number;
  batting: string;
  runs: number;
  wickets: number;
  balls: Ball[];
  done: boolean;
}
const FILTERS = { all: "Every ball", big: "Fours and sixes", out: "Wickets" } as const;

/** The newest over first, and the newest ball first inside it. */
function byOver(balls: Ball[]) {
  const out: Over[] = [];
  for (let i = balls.length - 1; i >= 0; i--) {
    const b = balls[i]!;
    const key = `${b.innings}-${b.over}`;
    let o = out.at(-1);
    if (o?.key !== key)
      out.push(
        (o = {
          key,
          innings: b.innings,
          over: b.over,
          batting: b.batting,
          runs: 0,
          wickets: 0,
          balls: [],
          done: b.overDone,
        }),
      );
    o.balls.push(b);
    o.runs += b.runs;
    o.wickets += Number(b.isWicket);
  }
  return out;
}

export function Commentary({ live }: { live: LiveState }) {
  const [filter, setFilter] = useState<keyof typeof FILTERS>("all");
  const [shown, setShown] = useState(4);
  const overs = useMemo(() => byOver(live.balls), [live.balls]);
  const picked =
    filter === "all" ? null : live.balls.filter((b) => (filter === "out" ? b.isWicket : b.runsBat >= 4)).reverse();
  const byAi = live.balls.some((b) => b.commentarySource === "ai");
  const newest = live.balls.at(-1)?.seq ?? 0;
  const summary = live.innings.filter((c) => c.done && c.summary).at(-1)?.summary;
  return (
    <>
      {summary && (
        <section className="summary" aria-label="Innings summary">
          <h2>{summary.headline}</h2>
          <ul>
            {summary.highlights.map((h) => (
              <li key={h}>{h}</li>
            ))}
          </ul>
          <p className="hint">
            {summary.source === "ai"
              ? "Written by AI from the scorecard, and checked against it."
              : "Written from the scorecard."}
          </p>
        </section>
      )}
      <div className="panel-top">
        <h2>Ball by ball</h2>
        <div className="switch" role="group" aria-label="Which balls">
          {Object.entries(FILTERS).map(([k, name]) => (
            <button
              key={k}
              type="button"
              aria-pressed={filter === k}
              onClick={() => setFilter(k as keyof typeof FILTERS)}
            >
              {name}
            </button>
          ))}
        </div>
      </div>
      {!live.balls.length && <p className="hint">The first ball is on its way.</p>}
      {byAi && (
        <p className="hint">
          An AI writes the commentary from what was recorded about each ball, and every line is checked against it.
          Until it's ready you see a built-in one.
        </p>
      )}
      {picked ? (
        picked.length ? (
          <ol className="feed">
            {picked.map((b) => (
              <BallRow key={b.seq} ball={b} />
            ))}
          </ol>
        ) : (
          <p className="hint">{filter === "out" ? "No wickets have fallen yet." : "No boundaries yet."}</p>
        )
      ) : (
        overs.slice(0, shown).map((o) => (
          <section key={o.key} className="over" aria-label={`Over ${o.over}`}>
            <h3>
              <span>Over {o.over}</span>
              <span className="num">
                {o.batting} {plural(o.runs, "run")}
                {o.wickets ? `, ${plural(o.wickets, "wicket")}` : ""}
              </span>
            </h3>
            <ol className="feed">
              {o.balls.map((b) => (
                <BallRow key={b.seq} ball={b} writing={byAi && b.seq > newest - 12} />
              ))}
            </ol>
          </section>
        ))
      )}
      {!picked && overs.length > shown && (
        <button type="button" className="btn quiet block" onClick={() => setShown(shown + 6)}>
          Show earlier overs
        </button>
      )}
    </>
  );
}
