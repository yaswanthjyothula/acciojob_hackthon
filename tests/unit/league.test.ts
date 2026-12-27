import { expect, it } from "vitest";
import { standings } from "../../server/site/league.ts";
import type { LeagueSide } from "../../shared/site.ts";

const team = (id: string) => ({ id, name: id.toUpperCase(), short: id, colour: "#3ddc97" });
const [a, b, c] = [team("a"), team("b"), team("c")];
const side = (t: typeof a, runs: number, wickets: number, balls: number): LeagueSide => ({
  team: t,
  runs,
  wickets,
  balls,
});

it("gives two points for a win and one for a tie, and settles level points on net run rate", () => {
  const rows = standings(
    [a, b, c],
    [
      { first: side(a, 160, 5, 120), second: side(b, 120, 10, 90) }, // a won, and b was bowled out in 15 overs
      { first: side(c, 150, 7, 120), second: side(b, 150, 8, 120) }, // tied
      { first: side(c, 100, 10, 60), second: side(a, 101, 2, 60) }, // a chased it in 10 overs
    ],
    20,
  );
  expect(rows.map((r) => [r.team.id, r.played, r.won, r.lost, r.tied, r.points])).toEqual([
    ["a", 2, 2, 0, 0, 4],
    ["b", 2, 0, 1, 1, 1],
    ["c", 2, 0, 1, 1, 1],
  ]);
  // a made 261 in 30 overs, and gave away 220 in 40: both sides it bowled out count as 20 overs each.
  expect(rows[0]!.rate).toBeCloseTo(261 / 30 - 220 / 40, 3);
  // b: 270 in 40 against 310 in 40. c: 250 in 40 against 251 in 30.
  expect(rows[1]!.rate).toBeCloseTo(270 / 40 - 310 / 40, 3);
  expect(rows[2]!.rate).toBeCloseTo(250 / 40 - 251 / 30, 3);
});

it("has a row for a side that hasn't played yet", () => {
  expect(standings([a, b], [], 20).map((r) => [r.points, r.rate])).toEqual([
    [0, 0],
    [0, 0],
  ]);
});
