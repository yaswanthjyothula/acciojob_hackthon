import { useRef } from "react";
import type { Ball } from "../../../shared/types.ts";
import { Mark } from "../../ui/bits.tsx";

/** Who wrote a line. A new ball has a built-in one, and three dots say the AI is still writing its own. */
export function Writer({ ball, writing }: { ball: Ball; writing?: boolean }) {
  if (ball.commentarySource === "ai") return <span className="by">AI</span>;
  if (ball.commentarySource === "scorer") return <span className="by is-scorer">Scorer</span>;
  if (!writing) return null;
  return (
    <span className="by is-writing">
      <i />
      <i />
      <i />
    </span>
  );
}

/** One delivery: what it was, who bowled it to whom, and a line about it. */
export function BallRow({ ball: b, writing }: { ball: Ball; writing?: boolean }) {
  const first = useRef(b.commentarySource); // only a line that changes while you watch is lit up
  return (
    <li className={`ball-row ${b.isWicket ? "is-wicket" : b.runsBat >= 4 ? "is-big" : ""}`}>
      <Mark ball={b} />
      <div>
        <p className="ball-who">
          <b className="num">{b.overText}</b> {b.bowler.name} to {b.batter.name}
          {b.freeHit && <span className="badge kit">Free hit</span>}
        </p>
        <p className={b.commentarySource !== first.current ? "just-written" : undefined}>
          {b.commentary}
          <span aria-hidden="true">
            <Writer ball={b} writing={writing} />
          </span>
        </p>
      </div>
      <span className="num ball-score">
        {b.score.runs}/{b.score.wickets}
      </span>
    </li>
  );
}
