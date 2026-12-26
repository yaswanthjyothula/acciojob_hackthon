import { oversText, runRate } from "./cricket.ts";
import { conceded, outText } from "./desk.ts";
import type { Ball, BowlerRow, InningsCard } from "./types.ts";

/**
 * Adds one ball to a scorecard, so the card moves with the ball instead of waiting for a
 * refetch. Returns null for a ball from an innings we have no card for: fetch a new one.
 * `before` is the balls already seen, which is how a maiden over is recognised.
 */
export function applyBall(cards: InningsCard[], b: Ball, before: Ball[] = []): InningsCard[] | null {
  const at = cards.findIndex((c) => c.innings === b.innings && c.batting.short === b.batting);
  if (at < 0) return null;
  const c = cards[at]!;
  const batters = c.batters.map((x) => ({ ...x }));
  const bowlers = c.bowlers.map((x) => ({ ...x }));
  let yetToBat = c.yetToBat;
  for (const p of [b.batter, b.nonStriker]) {
    const row = batters.find((x) => x.id === p.id);
    if (row) {
      if (row.out === "retired hurt") row.out = null;
      continue;
    }
    batters.push({ id: p.id, name: p.name, runs: 0, balls: 0, fours: 0, sixes: 0, strikeRate: 0, out: null });
    yetToBat = yetToBat.filter((n) => n !== p.name);
  }
  const bat = batters.find((x) => x.id === b.batter.id)!;
  bat.runs = b.batter.runs;
  bat.balls = b.batter.balls;
  bat.fours += Number(b.runsBat === 4);
  bat.sixes += Number(b.runsBat === 6);
  bat.strikeRate = bat.balls ? Math.round((bat.runs * 1000) / bat.balls) / 10 : 0;
  if (b.isWicket)
    batters.find((x) => x.id === b.out!.id)!.out = outText(
      b.wicketKind!,
      b.bowler.name,
      b.fielder,
      b.fielder === b.bowler.name,
    );

  let bowl = bowlers.find((x) => x.id === b.bowler.id);
  if (!bowl) {
    const fresh: BowlerRow = {
      id: b.bowler.id,
      name: b.bowler.name,
      overs: "0.0",
      legalBalls: 0,
      runs: 0,
      wickets: 0,
      wides: 0,
      noBalls: 0,
      maidens: 0,
      economy: 0,
    };
    bowlers.push((bowl = fresh));
  }
  bowl.legalBalls += Number(b.legal);
  bowl.overs = oversText(bowl.legalBalls);
  bowl.runs = b.bowler.runs;
  bowl.wickets = b.bowler.wickets;
  bowl.wides += Number(b.extraType === "wide");
  bowl.noBalls += Number(b.extraType === "noball");
  bowl.economy = runRate(bowl.runs, bowl.legalBalls);
  if (b.ball === 6) {
    const over = [...before.filter((x) => x.innings === b.innings && x.over === b.over && x.seq < b.seq), b];
    bowl.maidens += Number(
      over.filter((x) => x.legal).length === 6 && over.every((x) => !conceded(x.runsBat, x.extraType, x.extras)),
    );
  }

  const x = c.extrasBy;
  const extrasBy = {
    wides: x.wides + (b.extraType === "wide" ? b.extras : 0),
    noBalls: x.noBalls + Number(b.extraType === "noball"),
    byes: x.byes + (b.extraType === "bye" ? b.extras : b.extraType === "noball" ? b.extras - 1 : 0),
    legByes: x.legByes + (b.extraType === "legbye" ? b.extras : 0),
  };
  const next = [...cards];
  next[at] = {
    ...c,
    batters,
    bowlers,
    yetToBat,
    score: b.score,
    extras: c.extras + b.extras,
    extrasBy,
    done: b.inningsDone,
  };
  return next;
}
