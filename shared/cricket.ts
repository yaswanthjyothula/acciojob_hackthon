import type { Ball, BatterRow, BowlerRow, Bucket, Score } from "./types.ts";

/** Drops every ball that was taken back, along with the rows that took them back. */
export function standing(balls: Ball[]): Ball[] {
  const gone = new Set(balls.filter((b) => b.type === "undo").map((b) => b.undoes));
  return gone.size || balls.some((b) => b.type === "undo")
    ? balls.filter((b) => b.type === "ball" && !gone.has(b.seq))
    : balls;
}

export const oversText = (legal: number) => `${Math.floor(legal / 6)}.${legal % 6}`;
/** For a sentence: "2 overs", "1 over", "2.3 overs". */
export const oversWords = (legal: number) =>
  `${legal % 6 ? oversText(legal) : legal / 6} over${legal === 6 ? "" : "s"}`;
export const runRate = (runs: number, legal: number) => (legal ? Math.round((runs * 600) / legal) / 100 : 0);
export const bucketOf = (runs: number): Bucket => (runs <= 5 ? "0-5" : runs <= 10 ? "6-10" : "11+");

/** What goes in the circle next to a ball: 4, W, wd, 1lb ... */
export function ballMark(b: Pick<Ball, "isWicket" | "extraType" | "runs" | "runsBat">): string {
  if (b.isWicket) return "W";
  if (b.extraType === "wide") return "wd";
  if (b.extraType === "noball") return b.runsBat ? `${b.runsBat}nb` : "nb";
  if (b.extraType === "bye") return `${b.runs}b`;
  if (b.extraType === "legbye") return `${b.runs}lb`;
  return String(b.runs);
}

/** The words a screen reader hears for the same circle. */
export function ballWords(b: Pick<Ball, "isWicket" | "wicketKind" | "extraType" | "runs">): string {
  if (b.isWicket) return `wicket, ${b.wicketKind}`;
  if (b.extraType === "wide") return "wide";
  if (b.extraType === "noball") return `no-ball, ${b.runs} in total`;
  if (b.extraType) return `${b.runs} ${b.extraType === "bye" ? "bye" : "leg bye"}`;
  return b.runs === 0
    ? "no run"
    : b.runs === 1
      ? "1 run"
      : b.runs === 4
        ? "four"
        : b.runs === 6
          ? "six"
          : `${b.runs} runs`;
}

/** Chase arithmetic, or null when no chase is on. */
export function chase(score: Score, overs = 20) {
  if (score.target === null) return null;
  const need = Math.max(0, score.target - score.runs);
  const ballsLeft = Math.max(0, overs * 6 - score.legalBalls);
  return { need, ballsLeft, requiredRate: ballsLeft ? Math.round((need * 600) / ballsLeft) / 100 : 0 };
}

export interface Tally {
  runs: number;
  wickets: number;
  legalBalls: number;
  extras: number;
  batters: BatterRow[];
  bowlers: BowlerRow[];
}

/**
 * Rebuilds a scorecard from raw balls. The database keeps its own running totals;
 * this is a second, independent count, used by the tests to prove the two agree.
 */
export function tally(balls: Ball[]): Tally {
  const t: Tally = { runs: 0, wickets: 0, legalBalls: 0, extras: 0, batters: [], bowlers: [] };
  const bats = new Map<string, BatterRow>();
  const bowls = new Map<string, BowlerRow>();
  const batter = (id: string, name: string) => {
    let row = bats.get(id);
    if (!row) bats.set(id, (row = { id, name, runs: 0, balls: 0, fours: 0, sixes: 0, strikeRate: 0, out: null }));
    return row;
  };
  for (const b of balls) {
    const bat = batter(b.batter.id, b.batter.name);
    batter(b.nonStriker.id, b.nonStriker.name);
    let bowl = bowls.get(b.bowler.id);
    if (!bowl)
      bowls.set(
        b.bowler.id,
        (bowl = {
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
        }),
      );
    t.runs += b.runs;
    t.extras += b.extras;
    t.legalBalls += Number(b.legal);
    bat.runs += b.runsBat;
    if (b.extraType !== "wide") bat.balls++;
    if (b.runsBat === 4) bat.fours++;
    if (b.runsBat === 6) bat.sixes++;
    bowl.legalBalls += Number(b.legal);
    bowl.runs += b.runsBat + (b.extraType === "wide" ? b.extras : Number(b.extraType === "noball"));
    if (b.extraType === "wide") bowl.wides++;
    if (b.extraType === "noball") bowl.noBalls++;
    if (b.isWicket) {
      t.wickets++;
      batter(b.out!.id, b.out!.name).out = b.wicketKind;
      if (b.wicketKind !== "run out") bowl.wickets++;
    }
  }
  for (const r of bats.values()) r.strikeRate = r.balls ? Math.round((r.runs * 1000) / r.balls) / 10 : 0;
  for (const r of bowls.values()) {
    r.overs = oversText(r.legalBalls);
    r.economy = runRate(r.runs, r.legalBalls);
  }
  t.batters = [...bats.values()];
  t.bowlers = [...bowls.values()];
  return t;
}
