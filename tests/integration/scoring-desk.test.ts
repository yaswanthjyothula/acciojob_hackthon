import type { PGlite } from "@electric-sql/pglite";
import { beforeEach, describe, expect, it } from "vitest";
import type { Db } from "../../server/db.ts";
import { Matches } from "../../server/matches.ts";
import { freshDb } from "../helpers.ts";

/** A person scoring a match. Hyderabad (hyd-1 to hyd-11) bat, Mumbai bowl. */
describe("scoring desk engine", () => {
  let lite: PGlite, db: Db, cards: Matches;
  const id = "m1";
  const score = async (o: object) => (await db.query("select krikbuzz.record_ball($1, $2::jsonb) as b", [id, JSON.stringify(o)]))[0]!.b;
  const many = async (n: number, o: object = {}) => { let b; for (let i = 0; i < n; i++) b = await score(o); return b; };
  const match = async () => (await db.query("select * from krikbuzz.matches where id = $1", [id]))[0]!;
  const undo = async () => (await db.query("select krikbuzz.undo_ball($1) as b", [id]))[0]!.b;
  const state = async () => {
    const m = await match();
    const { last_seq: _, ...rest } = m;
    return JSON.stringify([rest, await cards.scorecard(id, 1)]);
  };
  const bowler = (p: string) => db.query("select krikbuzz.set_bowler($1, $2)", [id, p]);

  beforeEach(async () => {
    ({ lite, db } = await freshDb());
    cards = new Matches(db);
    await db.query(`insert into krikbuzz.matches (id, title, overs, mode, phase, home_team, away_team, toss_winner, toss_choice)
      values ($1, 'Final', 5, 'manual', 'scheduled', 'hyd', 'mum', 'mum', 'bowl')`, [id]);
    await db.query("select krikbuzz.open_innings($1, 'hyd-1', 'hyd-2', 'mum-8')", [id]);
  });

  it("puts the right side in to bat after the toss", async () => {
    const [i] = await db.query("select batting_team, bowling_team from krikbuzz.innings where match_id = $1", [id]);
    expect(i).toEqual({ batting_team: "hyd", bowling_team: "mum" });
  });

  it("changes strike for odd runs, wides run and overs", async () => {
    const strike = async () => (await match()).striker;
    await score({ bat: 1 }); expect(await strike()).toBe("hyd-2");
    await score({ bat: 2 }); expect(await strike()).toBe("hyd-2");
    await score({ extra: "wide", extras: 1 }); expect(await strike()).toBe("hyd-2");
    await score({ extra: "wide", extras: 2 }); expect(await strike()).toBe("hyd-1");
    await score({ extra: "legbye", extras: 1 }); expect(await strike()).toBe("hyd-2");
    await many(3); expect(await strike()).toBe("hyd-1"); // six legal balls: the ends change
    expect((await match()).bowler).toBeNull();
  });

  it("gives extras to the right columns", async () => {
    await score({ extra: "noball", extras: 1, bat: 4 });
    await score({ extra: "bye", extras: 4 });
    const [c] = await cards.scorecard(id, 1);
    expect(c!.score).toMatchObject({ runs: 9, legalBalls: 1 });
    expect(c!.extras).toBe(5);
    expect(c!.bowlers[0]).toMatchObject({ runs: 5, noBalls: 1 });
    expect(c!.batters[0]).toMatchObject({ runs: 4, balls: 2, fours: 1 });
  });

  it("allows only a run out on a free hit, which a wide carries over", async () => {
    await score({ extra: "noball", extras: 1 });
    await expect(score({ wicket: "bowled" })).rejects.toThrow(/free hit/);
    await score({ extra: "wide", extras: 1 });
    expect((await match()).free_hit).toBe(true);
    expect((await score({ wicket: "run out", fielder: "mum-3" })).freeHit).toBe(true);
    expect((await match()).free_hit).toBe(false);
  });

  it("can run out the non-striker, with the runs they completed", async () => {
    const b = await score({ bat: 1, wicket: "run out", out: "non_striker", fielder: "mum-3", nextBatter: "hyd-7" });
    expect(b.out).toEqual({ id: "hyd-2", name: "Kiran Vemula" });
    expect(b.score).toMatchObject({ runs: 1, wickets: 1 });
    const [c] = await cards.scorecard(id, 1);
    expect(c!.batters.map((x) => [x.id, x.runs, x.out])).toEqual([["hyd-1", 1, null], ["hyd-2", 0, "run out (Neel Dadarkar)"], ["hyd-7", 0, null]]);
    expect(c!.bowlers[0]!.wickets).toBe(0);
    expect(await match()).toMatchObject({ striker: "hyd-7", non_striker: "hyd-1" });
  });

  it("refuses what the laws of cricket do", async () => {
    await expect(score({ wicket: "caught" })).rejects.toThrow(/fielder/);
    await expect(score({ wicket: "bowled", nextBatter: "hyd-2" })).rejects.toThrow(/hasn't been in/);
    await expect(score({ wicket: "bowled", nextBatter: "mum-1" })).rejects.toThrow(/hasn't been in/);
    await expect(score({ bat: 9 })).rejects.toThrow(/possible/);
    await expect(score({ bat: 2, extra: "wide", extras: 1 })).rejects.toThrow(/wide/);
    await many(6);
    await expect(score({ bat: 1 })).rejects.toThrow(/who bowls/);
    await expect(bowler("mum-8")).rejects.toThrow(/in a row/);
    await bowler("mum-9"); await many(6);
    await expect(bowler("mum-8")).rejects.toThrow(/every over allowed/); // one over each in a five-over game
  });

  it("scores a double tap once", async () => {
    const requestId = "8d3f1c52-6f0e-4a51-9d0c-5a4a6f3f7b11";
    const [a, b] = [await score({ bat: 4, requestId }), await score({ bat: 4, requestId })];
    expect(a.seq).toBe(b.seq);
    expect(b.score.runs).toBe(4);
  });

  it("undo restores everything exactly, whatever the ball was", async () => {
    await many(5, { bat: 1 });
    const balls = [{ bat: 4 }, { extra: "wide", extras: 5 }, { extra: "noball", extras: 1, bat: 6 }, { wicket: "caught", fielder: "mum-8", nextBatter: "hyd-5" }, { bat: 3, wicket: "run out", out: "non_striker", fielder: "mum-1" }];
    for (const ball of balls) {
      const before = await state();
      const b = await score(ball);
      const u = await undo();
      expect(await state()).toBe(before);
      expect(u).toMatchObject({ type: "undo", undoes: b.seq, seq: b.seq + 1 });
    }
    expect((await score({ bat: 1 })).overDone).toBe(true); // and play goes on
  });

  it("undoing the ball that ended an innings reopens it, and its predictions", async () => {
    const [u] = await db.query("insert into krikbuzz.users (email, name, password_hash) values ('a@b.c', 'A', 'x') returning id");
    const predict = async (inn: number, ov: number) => (await db.query("select krikbuzz.predict($1, $2, $3, $4, '0-5') r", [id, u!.id, inn, ov]))[0]!.r;
    for (const [n, p] of ["mum-8", "mum-9", "mum-10", "mum-11", "mum-7"].entries()) {
      if (n) await bowler(p);
      if (n === 4) expect(await predict(1, 5)).toBe("ok");
      await many(n === 4 ? 5 : 6, { bat: 2 });
    }
    const before = await state();
    await score({ bat: 2 });
    expect((await match()).phase).toBe("innings_over");
    expect((await db.query("select status from krikbuzz.predictions"))[0]!.status).toBe("scored");
    await db.query("select krikbuzz.open_innings($1, 'mum-1', 'mum-2', 'hyd-8')", [id]); // the chase was even set up
    await undo();
    expect(await state()).toBe(before);
    expect((await db.query("select status, points from krikbuzz.predictions"))[0]).toEqual({ status: "open", points: 0 });
    expect(await predict(1, 5)).toBe("locked");
  });

  it("an over stays locked to predictions when its first ball is undone", async () => {
    const [u] = await db.query("insert into krikbuzz.users (email, name, password_hash) values ('a@b.c', 'A', 'x') returning id");
    await score({ bat: 6 });
    await undo();
    expect((await db.query("select krikbuzz.predict($1, $2, 1, 1, '11+') r", [id, u!.id]))[0]!.r).toBe("locked");
  });

  it("finishes the match, and the desk then stays closed", async () => {
    await many(6, { bat: 1 });
    await db.query("select krikbuzz.close_innings($1)", [id]);
    await db.query("select krikbuzz.open_innings($1, 'mum-1', 'mum-2', 'hyd-8')", [id]);
    await score({ bat: 6 });
    await score({ bat: 1 });
    expect(await match()).toMatchObject({ phase: "finished", result: "Mumbai Monsoon won by 10 wickets" });
    await expect(score({ bat: 1 })).rejects.toThrow();
    await undo();
    expect((await match()).phase).toBe("live");
  });

  it("counts a maiden", async () => {
    await many(6);
    expect((await db.query("select maidens from krikbuzz.bowling where match_id = $1", [id]))[0]!.maidens).toBe(1);
  });

  it("the desk can't touch the simulator's match, and the simulator can't touch the desk's", async () => {
    await expect(db.query("select krikbuzz.undo_ball('demo')")).rejects.toThrow(/simulator/);
    expect((await db.query("select krikbuzz.tick($1) t", [id]))[0]!.t).toBe(false);
  });
});
