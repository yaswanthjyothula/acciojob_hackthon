import { expect, it } from "vitest";
import { Matches } from "../../server/fan/matches.ts";
import { applyBall } from "../../shared/apply.ts";
import { bowl, freshDb } from "../helpers.ts";

it("the card a browser builds ball by ball always equals the server's", async () => {
  const { db } = await freshDb(0.11);
  const matches = new Matches(db);
  await bowl(db, 1);
  let cards = await matches.scorecard("demo", 1);
  let checked = 0;
  const seen = await matches.ballsAfter("demo", 0);
  for (let i = 0; i < 24; i++) {
    const from = (await matches.row("demo")).last_seq;
    await bowl(db, 11);
    for (const ball of await matches.ballsAfter("demo", from)) {
      if (ball.fixture !== 1) return void expect(checked).toBeGreaterThan(10);
      const next = applyBall(cards, ball, seen);
      if (next) cards = next;
      else
        cards = [
          ...cards,
          ...(await (async () => {
            // A new innings: start from an empty card, as a refetch at that moment would give.
            const c = (await matches.scorecard("demo", 1)).find((x) => x.innings === ball.innings)!;
            const all = [...c.batters.map((b) => b.name), ...c.yetToBat];
            return applyBall(
              [
                {
                  ...c,
                  batters: [],
                  bowlers: [],
                  yetToBat: all,
                  extras: 0,
                  extrasBy: { wides: 0, noBalls: 0, byes: 0, legByes: 0 },
                },
              ],
              ball,
              seen,
            )!;
          })()),
        ];
      seen.push(ball);
    }
    const now = (await matches.row("demo")).fixture;
    if (now !== 1) return void expect(checked).toBeGreaterThan(10);
    const server = await matches.scorecard("demo", 1);
    for (const s of server) {
      const mine = cards.find((c) => c.innings === s.innings)!;
      expect(mine.score).toEqual(s.score);
      expect(mine.bowlers).toEqual(s.bowlers);
      expect(mine.extras).toBe(s.extras);
      expect(mine.extrasBy).toEqual(s.extrasBy);
      // A batter who has just walked in shows up on the browser's card with their first ball.
      expect(s.batters.slice(0, mine.batters.length).map(({ keeper: _, ...b }) => b)).toEqual(
        mine.batters.map(({ keeper: _, ...b }) => b),
      );
    }
    checked++;
  }
}, 30_000);
