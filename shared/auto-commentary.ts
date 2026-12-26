import type { Ball } from "./types.ts";

type Facts = Omit<Ball, "commentary" | "commentarySource">;
const side = (angle: number) => {
  const a = ((angle % 360) + 360) % 360;
  if (a < 25 || a >= 335) return "straight down the ground";
  if (a < 70) return "over mid-off";
  if (a < 115) return "through the covers";
  if (a < 150) return "past point";
  if (a < 210) return "behind the keeper";
  if (a < 245) return "round to fine leg";
  if (a < 290) return "through square leg";
  return "over midwicket";
};

/**
 * One line per ball from the ball's own data, with no model involved. It shows
 * the instant a ball lands and is replaced when the AI line arrives.
 */
export function autoCommentary(b: Facts): string {
  const bat = b.batter.name;
  const bowl = b.bowler.name;
  const where = side(b.shot.angle);
  const pick = (...lines: string[]) => lines[b.seq % lines.length]!;
  if (b.isWicket) {
    const gone = `${bat} goes for ${b.batter.runs} off ${b.batter.balls}.`;
    switch (b.wicketKind) {
      case "caught": return pick(`In the air, and ${b.fielder} takes it! ${gone}`, `${bowl} draws the mistake and ${b.fielder} holds on. ${gone}`);
      case "bowled": return pick(`Through the gate! ${bowl} hits the stumps. ${gone}`, `Timber! ${bowl} beats the bat completely. ${gone}`);
      case "lbw": return `Trapped in front! ${bowl} gets the finger. ${gone}`;
      case "stumped": return `Out of the crease and ${b.fielder} whips off the bails. ${gone}`;
      default: return `Mix-up in the middle and ${b.fielder} finishes it. Run out! ${gone}`;
    }
  }
  if (b.extraType === "wide") return `${bowl} loses the line and that is called wide.`;
  if (b.extraType === "noball") return b.runsBat ? `No-ball from ${bowl}, and ${bat} adds ${b.runsBat} to it.` : `${bowl} oversteps. No-ball.`;
  if (b.extraType) return `Off the ${b.extraType === "bye" ? "keeper's side" : "pads"}, and they scamper a ${b.extraType === "bye" ? "bye" : "leg bye"}.`;
  switch (b.runsBat) {
    case 6: return pick(`Six! ${bat} launches ${bowl} ${where}.`, `Gone all the way! ${bat} sends it ${b.shot.distance} metres.`);
    case 4: return pick(`Four! ${bat} finds the rope ${where}.`, `${bat} times it ${where} and nobody is stopping that. Four.`);
    case 3: return `${bat} places it ${where} and they come back for three.`;
    case 2: return `Worked ${where} by ${bat} for a couple.`;
    case 1: return pick(`${bat} nudges it ${where} for a single.`, `Quick single, ${bat} gets off strike.`);
    default: return pick(`${b.length[0]!.toUpperCase()}${b.length.slice(1)} from ${bowl}, and ${bat} can't get it away.`, `${bat} defends. No run.`, `Tight from ${bowl}. Dot ball.`);
  }
}
