import { describe, expect, it } from "vitest";
import { numbersGrounded, numbersIn } from "../../server/ai/guard.ts";
import { ballMark, bucketOf, chase, oversText, runRate } from "../../shared/cricket.ts";

describe("cricket arithmetic", () => {
  it("counts overs in sixes, not tenths", () => {
    expect([0, 5, 6, 119, 120].map(oversText)).toEqual(["0.0", "0.5", "1.0", "19.5", "20.0"]);
  });
  it("works out run rate from legal balls", () => {
    expect(runRate(50, 30)).toBe(10);
    expect(runRate(5, 0)).toBe(0);
  });
  it("sorts over totals into buckets at the edges", () => {
    expect([0, 5, 6, 10, 11, 36].map(bucketOf)).toEqual(["0-5", "0-5", "6-10", "6-10", "11+", "11+"]);
  });
  it("works out a chase", () => {
    const score = { runs: 100, wickets: 2, legalBalls: 60, overs: "10.0", runRate: 10, target: 161 };
    expect(chase(score)).toEqual({ need: 61, ballsLeft: 60, requiredRate: 6.1 });
    expect(chase({ ...score, target: null })).toBeNull();
  });
  it("marks balls the way a scorer would", () => {
    expect(ballMark({ isWicket: true, extraType: null, runs: 0, runsBat: 0 })).toBe("W");
    expect(ballMark({ isWicket: false, extraType: "noball", runs: 5, runsBat: 4 })).toBe("4nb");
    expect(ballMark({ isWicket: false, extraType: "legbye", runs: 1, runsBat: 0 })).toBe("1lb");
  });
});

describe("number guard", () => {
  it("reads digits and words", () => {
    expect(numbersIn("A hat-trick, 45 off 30 and two sixes")).toEqual([45, 30, 3, 2, 6]);
  });
  it("only passes numbers found in the facts", () => {
    expect(numbersGrounded("45 off 30", { runs: 45, balls: 30 })).toBe(true);
    expect(numbersGrounded("fifty off 30", { runs: 45, balls: 30 })).toBe(false);
  });
});
