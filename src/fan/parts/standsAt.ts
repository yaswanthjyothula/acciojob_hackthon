import { chase } from "../../../shared/cricket.ts";
import type { Ball, MatchInfo } from "../../../shared/types.ts";
import { plural } from "../../ui/bits.tsx";

/** The one line under the score that says where the match stands. */
export function standsAt(m: MatchInfo, b: Ball | null): string {
  if (m.result) return m.result;
  const c = chase(m.score, m.overs);
  if (b?.inningsDone && b.innings === 2) {
    const short = m.score.target! - 1 - m.score.runs;
    return short < 0
      ? `${m.batting.name} win by ${plural(10 - m.score.wickets, "wicket")}`
      : short
        ? `${m.bowling.name} win by ${plural(short, "run")}`
        : "It's a tie";
  }
  if (m.status === "break" || (b?.inningsDone && b.innings === 1))
    return `${m.innings === 2 ? m.batting.name : m.bowling.name} need ${(m.innings === 2 ? m.score.target! - 1 : m.score.runs) + 1} to win`;
  if (c) return `Need ${plural(c.need, "run")} off ${plural(c.ballsLeft, "ball")}`;
  return m.score.legalBalls >= 12
    ? `Heading for ${Math.round(m.score.runs + (m.score.runRate * (m.overs * 6 - m.score.legalBalls)) / 6)}`
    : `${m.overs} overs a side`;
}
