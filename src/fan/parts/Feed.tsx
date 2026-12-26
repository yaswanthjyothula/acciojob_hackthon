import type { Ball } from "../../../shared/types.ts";
import { Mark } from "../../ui/bits.tsx";

/** One delivery: what it was, who bowled it to whom, and a line about it. */
export const BallRow = ({ ball: b }: { ball: Ball }) => (
  <li className={`ball-row ${b.isWicket ? "is-wicket" : b.runsBat >= 4 ? "is-big" : ""}`}>
    <Mark ball={b} />
    <div>
      <p className="ball-who">
        <b className="num">{b.overText}</b> {b.bowler.name} to {b.batter.name}
        {b.freeHit && <span className="badge kit">Free hit</span>}
      </p>
      <p>{b.commentary}</p>
    </div>
    <span className="num ball-score">
      {b.score.runs}/{b.score.wickets}
    </span>
  </li>
);
