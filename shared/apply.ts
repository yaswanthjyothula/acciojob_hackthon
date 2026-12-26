import { oversText, runRate } from "./cricket.ts";
import type { Ball, InningsCard } from "./types.ts";

/** How the scorecard will describe a wicket. Matches the wording the database writes. */
function outText(b: Ball) {
  switch (b.wicketKind) {
    case "caught": return `c ${b.fielder} b ${b.bowler.name}`;
    case "stumped": return `st ${b.fielder} b ${b.bowler.name}`;
    case "run out": return `run out (${b.fielder})`;
    case "lbw": return `lbw b ${b.bowler.name}`;
    default: return `b ${b.bowler.name}`;
  }
}

/**
 * Adds one ball to a scorecard, so the card moves with the ball instead of waiting for a
 * refetch. Returns null for a ball from an innings we have no card for: fetch a new one.
 */
export function applyBall(cards: InningsCard[], b: Ball): InningsCard[] | null {
  const at = cards.findIndex((c) => c.innings === b.innings && c.batting.short === b.batting);
  if (at < 0) return null;
  const c = cards[at]!;
  const batters = c.batters.map((x) => ({ ...x }));
  const bowlers = c.bowlers.map((x) => ({ ...x }));
  let yetToBat = c.yetToBat;
  for (const p of [b.batter, b.nonStriker]) {
    if (batters.some((x) => x.id === p.id)) continue;
    batters.push({ id: p.id, name: p.name, runs: 0, balls: 0, fours: 0, sixes: 0, strikeRate: 0, out: null });
    yetToBat = yetToBat.filter((n) => n !== p.name);
  }
  const bat = batters.find((x) => x.id === b.batter.id)!;
  bat.runs = b.batter.runs;
  bat.balls = b.batter.balls;
  bat.fours += Number(b.runsBat === 4);
  bat.sixes += Number(b.runsBat === 6);
  bat.strikeRate = bat.balls ? Math.round((bat.runs * 1000) / bat.balls) / 10 : 0;
  if (b.isWicket) bat.out = outText(b);

  let bowl = bowlers.find((x) => x.id === b.bowler.id);
  if (!bowl) bowlers.push((bowl = { id: b.bowler.id, name: b.bowler.name, overs: "0.0", legalBalls: 0, runs: 0, wickets: 0, wides: 0, noBalls: 0, economy: 0 }));
  bowl.legalBalls += Number(b.legal);
  bowl.overs = oversText(bowl.legalBalls);
  bowl.runs = b.bowler.runs;
  bowl.wickets = b.bowler.wickets;
  bowl.wides += Number(b.extraType === "wide");
  bowl.noBalls += Number(b.extraType === "noball");
  bowl.economy = runRate(bowl.runs, bowl.legalBalls);

  const next = [...cards];
  next[at] = { ...c, batters, bowlers, yetToBat, score: b.score, extras: c.extras + b.extras, done: b.inningsDone };
  return next;
}
