import { beforeAll, describe, expect, it } from "vitest";
import { bowl, freshDb } from "../helpers.ts";
import type { Db } from "../../server/core/db.ts";

describe("cricket engine", () => {
  let db: Db;
  let balls: any[];
  beforeAll(async () => {
    ({ db } = await freshDb());
    balls = await bowl(db, 1500); // about six full matches
  }, 60_000);

  it("numbers every ball with no gaps", () => {
    expect(balls.map((b) => b.seq)).toEqual(balls.map((_, i) => i + 1));
  });

  it("never bowls more than six legal balls in an over, or twenty overs", () => {
    const overs = new Map<string, number>();
    for (const b of balls) {
      const key = `${b.fixture}/${b.innings}/${b.over}`;
      overs.set(key, (overs.get(key) ?? 0) + Number(b.legal));
      expect(b.over).toBeLessThanOrEqual(20);
    }
    expect(Math.max(...overs.values())).toBe(6);
  });

  it("stored totals match a recount of the balls", async () => {
    const rows = await db.query(`
      select i.runs, i.wickets, i.legal_balls, i.extras, r.* from krikbuzz.innings i
      join lateral (select sum(runs_bat + extras)::int r_runs, count(*) filter (where is_wicket)::int r_wkts,
        count(*) filter (where legal)::int r_legal, sum(extras)::int r_extras from krikbuzz.balls b
        where b.match_id = i.match_id and b.fixture = i.fixture and b.innings = i.innings) r on true`);
    expect(rows.length).toBeGreaterThan(8);
    for (const r of rows)
      expect([r.runs, r.wickets, r.legal_balls, r.extras]).toEqual([r.r_runs, r.r_wkts, r.r_legal, r.r_extras]);
  });

  it("batting and bowling cards add up to the innings", async () => {
    const rows = await db.query(`
      select i.runs, i.extras, i.wickets, i.legal_balls,
        (select sum(runs)::int from krikbuzz.batting x where (x.match_id, x.fixture, x.innings) = (i.match_id, i.fixture, i.innings)) bat,
        (select sum(legal_balls)::int from krikbuzz.bowling x where (x.match_id, x.fixture, x.innings) = (i.match_id, i.fixture, i.innings)) bowled,
        (select count(*)::int from krikbuzz.batting x where (x.match_id, x.fixture, x.innings) = (i.match_id, i.fixture, i.innings) and out_kind is not null) outs
      from krikbuzz.innings i`);
    for (const r of rows) expect([r.bat + r.extras, r.bowled, r.outs]).toEqual([r.runs, r.legal_balls, r.wickets]);
  });

  it("respects bowling limits", async () => {
    const [max] = await db.query("select max(legal_balls)::int m from krikbuzz.bowling");
    expect(max!.m).toBeLessThanOrEqual(24);
    const [repeat] = await db.query(`
      select count(*)::int n from (select distinct fixture, innings, over_no, bowler from krikbuzz.balls) a
      join (select distinct fixture, innings, over_no, bowler from krikbuzz.balls) b
      on a.fixture = b.fixture and a.innings = b.innings and a.bowler = b.bowler and b.over_no = a.over_no + 1`);
    expect(repeat!.n).toBe(0);
  });

  it("produces believable T20 scores and stops a chase at the target", async () => {
    const done = await db.query("select * from krikbuzz.innings where done");
    const first = done.filter((i) => i.innings === 1).map((i) => i.runs);
    const mean = first.reduce((a, b) => a + b, 0) / first.length;
    expect(mean).toBeGreaterThan(110);
    expect(mean).toBeLessThan(220);
    for (const i of done.filter((x) => x.innings === 2)) {
      expect(i.result).toBeTruthy();
      expect(i.runs).toBeLessThan(i.target + 6);
    }
  });

  it("bowls a realistic mix of outcomes", () => {
    const share = (f: (b: any) => boolean) => balls.filter(f).length / balls.length;
    expect(share((b) => b.runs === 0 && !b.isWicket)).toBeGreaterThan(0.2);
    expect(share((b) => b.runsBat === 1)).toBeGreaterThan(0.25);
    expect(share((b) => b.runsBat === 4)).toBeGreaterThan(0.07);
    expect(share((b) => b.runsBat === 6)).toBeGreaterThan(0.02);
    expect(share((b) => b.isWicket)).toBeGreaterThan(0.025);
    expect(share((b) => b.isWicket)).toBeLessThan(0.1);
    expect(share((b) => b.extras > 0)).toBeLessThan(0.12);
    for (const kind of ["caught", "bowled", "lbw", "run out"])
      expect(balls.some((b) => b.wicketKind === kind)).toBe(true);
  });

  it("tick only bowls when a ball is due", async () => {
    await db.query("update krikbuzz.matches set next_ball_at = now() + interval '1 hour'");
    expect((await db.query("select krikbuzz.tick('demo') t"))[0]!.t).toBe(false);
    await db.query("update krikbuzz.matches set next_ball_at = now() - interval '1 hour'");
    expect((await db.query("select krikbuzz.tick('demo') t"))[0]!.t).toBe(true);
    expect((await db.query("select krikbuzz.tick('demo') t"))[0]!.t).toBe(false);
  });

  it("scores predictions 10, 3 or 0", async () => {
    const [r] = await db.query(`select krikbuzz.points_for('0-5', 5) a, krikbuzz.points_for('6-10', 5) b,
      krikbuzz.points_for('11+', 5) c, krikbuzz.points_for('11+', 11) d, krikbuzz.points_for('6-10', 11) e`);
    expect(r).toEqual({ a: 10, b: 3, c: 0, d: 10, e: 3 });
  });
});
