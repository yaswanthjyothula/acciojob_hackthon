import type { Ball } from "./types.ts";

type Facts = Omit<Ball, "commentary" | "commentarySource">;
/** Where the ball went, in words, or nothing at all if nobody recorded it. */
export const where = (angle: number | null) => {
  if (angle === null) return "";
  const a = ((angle % 360) + 360) % 360;
  if (a < 25 || a >= 335) return " straight down the ground";
  if (a < 70) return " over mid-off";
  if (a < 115) return " through the covers";
  if (a < 150) return " past point";
  if (a < 210) return " behind the keeper";
  if (a < 245) return " round to fine leg";
  if (a < 290) return " through square leg";
  return " over midwicket";
};

/**
 * One line per ball from the ball's own data, with no model involved. It shows
 * the instant a ball lands and is replaced when the AI line arrives.
 */
export function autoCommentary(b: Facts): string {
  const bat = b.batter.name;
  const bowl = b.bowler.name;
  const to = where(b.shot.angle);
  const pick = (...lines: string[]) => lines[b.seq % lines.length]!;
  if (b.isWicket) {
    const other = !!b.out && b.out.id !== b.batter.id; // the ball doesn't carry the other batter's score
    const gone = other ? `${b.out!.name} has to go.` : `${bat} goes for ${b.batter.runs} off ${b.batter.balls}.`;
    switch (b.wicketKind) {
      case "caught":
        return b.fielder === bowl
          ? `Caught and bowled! ${bowl} takes it. ${gone}`
          : pick(
              `In the air, and ${b.fielder} takes it! ${gone}`,
              `${bowl} draws the mistake and ${b.fielder} holds on. ${gone}`,
            );
      case "bowled":
        return pick(
          `Through the gate! ${bowl} hits the stumps. ${gone}`,
          `Timber! ${bowl} beats the bat completely. ${gone}`,
        );
      case "lbw":
        return `Trapped in front! ${bowl} wins the lbw. ${gone}`;
      case "stumped":
        return `Out of the crease and ${b.fielder} whips off the bails. ${gone}`;
      case "hit wicket":
        return `${bat} dislodges the bails. Hit wicket! ${gone}`;
      default:
        return `Mix-up in the middle and ${b.fielder} finishes it. Run out! ${gone}`;
    }
  }
  if (b.extraType === "wide")
    return b.extras > 1
      ? `Wide, and it gets away for ${b.extras} in all.`
      : `${bowl} loses the line and that is called wide.`;
  if (b.extraType === "noball")
    return b.runsBat
      ? `No-ball from ${bowl}, and ${bat} adds ${b.runsBat} to it. The next ball is a free hit.`
      : `${bowl} oversteps. No-ball, and the next one is a free hit.`;
  if (b.extraType) {
    const name = b.extraType === "bye" ? "bye" : "leg bye";
    return b.extras === 1
      ? `Off the ${b.extraType === "bye" ? "keeper's side" : "pads"}, and they scamper a ${name}.`
      : `They pick up ${b.extras} ${name}s.`;
  }
  switch (b.runsBat) {
    case 6:
      return b.shot.distance
        ? pick(`Six! ${bat} launches ${bowl}${to}.`, `Gone all the way! ${bat} sends it ${b.shot.distance} metres.`)
        : `Six! ${bat} launches ${bowl}${to}.`;
    case 5:
      return `${bat} picks up five${to}.`;
    case 4:
      return pick(
        `Four! ${bat} finds the rope${to}.`,
        `${bat} times it${to || " beautifully"} and nobody is stopping that. Four.`,
      );
    case 3:
      return `${bat} places it${to || " in the gap"} and they come back for three.`;
    case 2:
      return `Worked${to || " away"} by ${bat} for a couple.`;
    case 1:
      return pick(`${bat} nudges it${to || " away"} for a single.`, `Quick single, ${bat} gets off strike.`);
    default:
      return b.length
        ? pick(
            `${b.length[0]!.toUpperCase()}${b.length.slice(1)} from ${bowl}, and ${bat} can't get it away.`,
            `${bat} defends. No run.`,
            `Tight from ${bowl}. Dot ball.`,
          )
        : pick(`${bat} defends. No run.`, `Tight from ${bowl}. Dot ball.`);
  }
}
