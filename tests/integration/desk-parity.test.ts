import { expect, it } from "vitest";
import { canComeIn, cannotBowl, play, Refused, side, type Desk, type Outcome, WICKETS } from "../../shared/desk.ts";
import { deskMatch, freshDb } from "../helpers.ts";

/** Repeatable dice, so a failure can be replayed. */
const dice = (seed: number) => () => {
  seed = (seed * 1103515245 + 12345) % 2147483648;
  return seed / 2147483648;
};

/** Mostly believable balls, with a good share of nonsense that both sides must refuse. */
function randomBall(d: Desk, r: () => number): Outcome {
  const pick = <T>(xs: readonly T[]) => xs[Math.floor(r() * xs.length)]!;
  const o: Outcome = {};
  const kind = r();
  if (kind < 0.62) o.bat = pick([0, 0, 0, 1, 1, 1, 2, 3, 4, 5, 6]);
  else if (kind < 0.78) {
    o.extra = pick(["wide", "noball", "bye", "legbye"] as const);
    o.extras = pick([1, 1, 1, 2, 3, 5]);
    if (r() < 0.5) o.bat = pick([0, 1, 4]);
  } else {
    o.wicket = pick(WICKETS);
    if (r() < 0.9) o.fielder = pick(side(d, d.bowling)).id;
    if (o.wicket === "run out") {
      o.bat = pick([0, 1, 2]);
      o.out = pick(["striker", "non_striker"] as const);
    }
    if (r() < 0.15) {
      o.extra = pick(["wide", "noball"] as const);
      o.extras = 1;
    }
  }
  if (o.wicket && r() < 0.6)
    o.nextBatter = pick(r() < 0.9 && canComeIn(d).length ? canComeIn(d) : side(d, d.batting)).id;
  if (!d.over.open) {
    const able = side(d, d.bowling).filter((p) => !cannotBowl(d, p.id));
    o.bowler = r() < 0.93 && able.length ? pick(able).id : pick(side(d, d.bowling)).id;
  }
  if (r() < 0.3) {
    o.angle = Math.floor(r() * 360);
    o.distance = Math.floor(r() * 90);
    o.length = pick(["full", "short"]);
  }
  return o;
}

const comparable = (d: Desk) => ({
  ...d,
  balls: d.balls.slice(-10).map(({ bowledAt: _, ...b }) => b),
  canReopen: undefined,
});

it.each([1, 2, 3, 4])(
  "the browser and the database score every random ball the same (seed %i)",
  async (seed) => {
    const { db } = await freshDb();
    const r = dice(seed * 7919);
    let played = 0;
    let refused = 0;
    for (let match = 0; match < 3; match++) {
      const m = await deskMatch(db, { id: `p${match}`, overs: 8 });
      await m.act({ kind: "start", striker: "hyd-1", nonStriker: "hyd-2", bowler: "mum-8" });
      let d = await m.desk();
      for (let i = 0; i < 260 && d.phase !== "finished"; i++) {
        if (d.phase === "innings_over") {
          await m.act({ kind: "start", striker: "mum-1", nonStriker: "mum-2", bowler: "hyd-8" });
          d = await m.desk();
        }
        const o = randomBall(d, r);
        let mine: Desk | null = null;
        let why = "";
        try {
          mine = play(d, o);
        } catch (e) {
          if (!(e instanceof Refused)) throw e;
          why = e.message;
        }
        const theirs = await m.act({ kind: "ball", ball: o, after: d.seq }).then(
          () => "",
          (e) => String(e.message),
        );
        expect(theirs, JSON.stringify(o)).toBe(why);
        if (!mine) {
          refused++;
          continue;
        }
        d = await m.desk();
        expect(comparable(mine), JSON.stringify(o)).toEqual(comparable(d));
        played++;
      }
      expect(d.phase).toBe("finished");
    }
    expect(played).toBeGreaterThan(100);
    expect(refused).toBeGreaterThan(20);
  },
  60_000,
);
