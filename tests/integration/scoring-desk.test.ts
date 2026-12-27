import { randomUUID } from "node:crypto";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { Db } from "../../server/core/db.ts";
import { Matches } from "../../server/fan/matches.ts";
import { deskMatch, freshDb } from "../helpers.ts";

/** A person scoring a match. Hyderabad (hyd-1 to hyd-11) bat, Mumbai bowl. */
describe("scoring desk engine", () => {
  let db: Db;
  let cards: Matches;
  let m: Awaited<ReturnType<typeof deskMatch>>;
  let n = 0;
  const ball = (o: object = {}) => m.act({ kind: "ball", ball: o });
  const many = async (times: number, o: object = {}) => {
    for (let i = 0; i < times; i++) await ball(o);
  };
  const undo = () => m.act({ kind: "undo" });
  const bowler = (player: string) => m.act({ kind: "bowler", player });
  /** Everything about the match except the sequence number, which only ever goes up. */
  const state = async () => {
    const { seq: _, ...d } = await m.desk();
    return { d, card: await cards.scorecard(m.id, 1) };
  };
  const fan = async () =>
    (
      await db.query("insert into krikbuzz.users (email, name, password_hash) values ($1, 'A', 'x') returning id", [
        `${randomUUID()}@b.c`,
      ])
    )[0]!.id;
  const predict = async (user: string, inn: number, ov: number, bucket = "0-5") =>
    (await db.query("select krikbuzz.predict($1, $2, $3, $4, $5) r", [m.id, user, inn, ov, bucket]))[0]!.r;

  const calls = () => db.query("select status, points from krikbuzz.predictions where match_id = $1", [m.id]);

  beforeAll(async () => {
    ({ db } = await freshDb());
    cards = new Matches(db);
  });
  beforeEach(async () => {
    m = await deskMatch(db, { id: `m${++n}` }); // a match each, so no test can lean on another
    await m.act({ kind: "start", striker: "hyd-1", nonStriker: "hyd-2", bowler: "mum-8" });
  });

  it("puts the right side in to bat after the toss", async () => {
    expect(await m.desk()).toMatchObject({ batting: "hyd", bowling: "mum", phase: "live", striker: "hyd-1" });
  });

  it("changes strike for odd runs, wides run and overs", async () => {
    const strike = async () => (await m.desk()).striker;
    await ball({ bat: 1 });
    expect(await strike()).toBe("hyd-2");
    await ball({ bat: 2 });
    expect(await strike()).toBe("hyd-2");
    await ball({ extra: "wide", extras: 1 });
    expect(await strike()).toBe("hyd-2");
    await ball({ extra: "wide", extras: 2 });
    expect(await strike()).toBe("hyd-1");
    await ball({ extra: "legbye", extras: 1 });
    expect(await strike()).toBe("hyd-2");
    await many(3);
    expect(await strike()).toBe("hyd-1"); // six legal balls: the ends change
    expect((await m.desk()).bowler).toBeNull();
  });

  it("gives extras to the right columns, and byes off a no-ball are not the bowler's", async () => {
    await ball({ extra: "noball", extras: 1, bat: 4 });
    await ball({ extra: "bye", extras: 4 });
    await ball({ extra: "noball", extras: 3 });
    const [c] = await cards.scorecard(m.id, 1);
    expect(c!.score).toMatchObject({ runs: 12, legalBalls: 1 });
    expect(c!.extras).toBe(8);
    expect(c!.extrasBy).toEqual({ wides: 0, noBalls: 2, byes: 6, legByes: 0 });
    expect(c!.bowlers[0]).toMatchObject({ runs: 6, noBalls: 2 });
    expect(c!.batters[0]).toMatchObject({ runs: 4, balls: 3, fours: 1 });
  });

  it("allows only a run out on a free hit, which a wide carries over", async () => {
    await ball({ extra: "noball", extras: 1 });
    await expect(ball({ wicket: "bowled" })).rejects.toThrow(/free hit/);
    await ball({ extra: "wide", extras: 1 });
    expect((await m.desk()).freeHit).toBe(true);
    await ball({ wicket: "run out", fielder: "mum-3" });
    const d = await m.desk();
    expect(d.balls.at(-1)!.freeHit).toBe(true);
    expect(d.freeHit).toBe(false);
  });

  it("can run out the non-striker, with the runs they completed", async () => {
    await ball({ bat: 1, wicket: "run out", out: "non_striker", fielder: "mum-3", nextBatter: "hyd-7" });
    const d = await m.desk();
    const [c] = await cards.scorecard(m.id, 1);
    expect(d.balls.at(-1)).toMatchObject({
      out: { id: "hyd-2", name: "Kiran Vemula" },
      score: { runs: 1, wickets: 1 },
    });
    expect(c!.batters.map((x) => [x.id, x.runs, x.out])).toEqual([
      ["hyd-1", 1, null],
      ["hyd-2", 0, "run out (Neel Dadarkar)"],
      ["hyd-7", 0, null],
    ]);
    expect(c!.bowlers[0]!.wickets).toBe(0);
    expect(d).toMatchObject({ striker: "hyd-7", nonStriker: "hyd-1" });
  });

  it("refuses what the laws of cricket do", async () => {
    await expect(ball({ wicket: "caught" })).rejects.toThrow(/fielder/);
    await expect(ball({ wicket: "bowled", nextBatter: "hyd-2" })).rejects.toThrow(/hasn't been in/);
    await expect(ball({ wicket: "bowled", nextBatter: "mum-1" })).rejects.toThrow(/hasn't been in/);
    await expect(ball({ bat: 9 })).rejects.toThrow(/possible/);
    await expect(ball({ bat: 2, extra: "wide", extras: 1 })).rejects.toThrow(/wide/);
    await many(6);
    await expect(ball({ bat: 1 })).rejects.toThrow(/who bowls/);
    await expect(bowler("mum-8")).rejects.toThrow(/in a row/);
    await bowler("mum-9");
    await many(6);
    await expect(bowler("mum-8")).rejects.toThrow(/every over allowed/); // one over each in a five-over game
  });

  it("counts the same press once, however many times it is sent", async () => {
    const press = { id: randomUUID(), kind: "ball", ball: { bat: 4 }, after: 0 };
    expect(await m.act(press)).toBe(true);
    expect(await m.act(press)).toBe(false);
    expect((await m.desk()).score.runs).toBe(4);
  });

  it("refuses a press made on an out-of-date desk, and keeps nothing of it", async () => {
    await ball({ bat: 1 });
    const late = { id: randomUUID(), kind: "ball", ball: { bat: 6 }, after: 0 };
    await expect(m.act(late)).rejects.toMatchObject({ hint: "stale" });
    expect((await m.desk()).score.runs).toBe(1);
    expect(await m.act({ ...late, after: 1 })).toBe(true); // the refused press did not use up its id
  });

  it("undo restores everything exactly, whatever the ball was", async () => {
    await many(5, { bat: 1 });
    const balls = [
      { bat: 4 },
      { extra: "wide", extras: 5 },
      { extra: "noball", extras: 1, bat: 6 },
      { wicket: "caught", fielder: "mum-8", nextBatter: "hyd-5" },
      { bat: 3, wicket: "run out", out: "non_striker", fielder: "mum-1" },
    ];
    for (const o of balls) {
      const before = await state();
      const { seq } = await m.desk();
      await ball(o);
      await undo();
      expect(await state()).toEqual(before);
      const [u] = await cards.ballsAfter(m.id, seq + 1);
      expect(u).toMatchObject({
        type: "undo",
        undoes: seq + 1,
        seq: seq + 2,
        isWicket: false,
        runs: 0,
        score: { runs: 5 },
      });
    }
    await ball({ bat: 1 }); // and play goes on
    expect((await m.desk()).balls.at(-1)!.overDone).toBe(true);
  });

  it("undoing the ball that ended an innings reopens it, and its predictions", async () => {
    const u = await fan();
    for (const p of ["mum-8", "mum-9", "mum-10", "mum-11"]) {
      if (p !== "mum-8") await bowler(p);
      await many(6, { bat: 2 });
    }
    await bowler("mum-7");
    expect(await predict(u, 1, 5)).toBe("ok");
    await many(5, { bat: 2 });
    const before = await state();
    await ball({ bat: 2 });
    expect((await m.desk()).phase).toBe("innings_over");
    expect((await calls())[0]!.status).toBe("scored");
    await m.act({ kind: "start", striker: "mum-1", nonStriker: "mum-2", bowler: "hyd-8" }); // the chase was even set up
    await undo();
    expect(await state()).toEqual(before);
    expect((await calls())[0]).toEqual({ status: "open", points: 0 });
    expect(await predict(u, 1, 5)).toBe("locked");
  });

  it("an over stays locked to predictions when its first ball is undone", async () => {
    await ball({ bat: 6 });
    await undo();
    expect(await predict(await fan(), 1, 1, "11+")).toBe("locked");
  });

  it("finishes the match, and the desk then stays closed until an undo", async () => {
    await many(6, { bat: 1 });
    await m.act({ kind: "close" });
    await m.act({ kind: "start", striker: "mum-1", nonStriker: "mum-2", bowler: "hyd-8" });
    await ball({ bat: 6 });
    await ball({ bat: 1 });
    expect(await m.desk()).toMatchObject({ phase: "finished", result: "Mumbai Monsoon won by 10 wickets" });
    await expect(ball({ bat: 1 })).rejects.toThrow("Start the innings before scoring a ball.");
    await undo();
    expect((await m.desk()).phase).toBe("live");
  });

  it("an innings ended by mistake can be reopened mid-over", async () => {
    const u = await fan();
    await predict(u, 1, 3);
    await many(8 - 2, { bat: 1 });
    await bowler("mum-9");
    await many(2, { bat: 1 });
    const before = await state();
    await m.act({ kind: "close" });
    expect(await m.desk()).toMatchObject({ phase: "innings_over", canReopen: true });
    expect((await calls())[0]!.status).toBe("void");
    await expect(undo()).rejects.toThrow(/Reopen/);
    await m.act({ kind: "reopen" });
    expect(await state()).toEqual(before);
    expect((await calls())[0]!.status).toBe("open");
  });

  it("an abandoned match has no winner, and can be picked up again", async () => {
    await ball({ bat: 4 });
    const before = await state();
    await m.act({ kind: "abandon" });
    expect(await m.desk()).toMatchObject({ phase: "finished", result: "Match abandoned" });
    await m.act({ kind: "reopen" });
    expect(await state()).toEqual(before);
  });

  it("a hurt batter goes off without being out, and can come back", async () => {
    await ball({ bat: 4 });
    await m.act({ kind: "batter", out: "hyd-1", in: "hyd-3" });
    let d = await m.desk();
    expect(d).toMatchObject({ striker: "hyd-3", score: { wickets: 0 } });
    await expect(m.act({ kind: "batter", out: "hyd-3", in: "hyd-2" })).rejects.toThrow(/hasn't been in/);
    await ball({ wicket: "bowled", nextBatter: "hyd-1" });
    d = await m.desk();
    expect(d.batters.find((b) => b.id === "hyd-1")).toMatchObject({ runs: 4, out: null });
    expect(d.score.wickets).toBe(1);
  });

  it("a batter sent in by mistake leaves no trace, but only before facing a ball", async () => {
    await m.act({ kind: "batter", out: "hyd-2", in: "hyd-5", mistake: true });
    expect((await m.desk()).batters.map((b) => b.id)).toEqual(["hyd-1", "hyd-5"]);
    await ball({ bat: 1 });
    await expect(m.act({ kind: "batter", out: "hyd-1", in: "hyd-2", mistake: true })).rejects.toThrow(/already faced/);
  });

  it("rain: fewer overs and a new target decide the match", async () => {
    await many(6, { bat: 2 });
    await m.act({ kind: "revise", overs: 3 });
    await m.act({ kind: "close" });
    await m.act({ kind: "revise", overs: 1, target: 9 });
    await m.act({ kind: "start", striker: "mum-1", nonStriker: "mum-2", bowler: "hyd-8" });
    await many(6, { bat: 1 });
    expect(await m.desk()).toMatchObject({
      phase: "finished",
      result: "Hyderabad Meteors won by 2 runs (revised target)",
    });
  });

  it("a side of six is all out for five", async () => {
    const x = await deskMatch(db, { id: "six" });
    for (const t of ["hyd", "mum"])
      await db.query(
        `insert into krikbuzz.lineups (match_id, team_id, player_id, position) select 'six', $1, $1 || '-' || n, n from generate_series(3, 8) n`,
        [t],
      );
    await expect(x.act({ kind: "start", striker: "hyd-1", nonStriker: "hyd-2", bowler: "mum-8" })).rejects.toThrow(
      /openers/,
    ); // not picked for this match
    await x.act({ kind: "start", striker: "hyd-3", nonStriker: "hyd-4", bowler: "mum-8" });
    for (let i = 0; i < 5; i++) await x.act({ kind: "ball", ball: { wicket: "bowled" } });
    expect(await x.desk()).toMatchObject({ phase: "innings_over", score: { wickets: 5 } });
  });

  it("counts a maiden", async () => {
    await many(6);
    expect((await m.desk()).bowlers[0]!.maidens).toBe(1);
  });

  it("rewording a ball changes its words and nothing else", async () => {
    await ball({ bat: 4 });
    const before = await m.desk();
    await db.query("select krikbuzz.edit_ball($1, 1, $2::jsonb)", [
      m.id,
      JSON.stringify({ commentary: "Driven on the up!", angle: 80, length: "full" }),
    ]);
    const [b] = await cards.ballsAfter(m.id, 0);
    expect(b).toMatchObject({
      commentary: "Driven on the up!",
      commentarySource: "scorer",
      length: "full",
      shot: { angle: 80, distance: null },
    });
    expect((await m.desk()).score).toEqual(before.score);
  });

  it("the desk can't touch the simulator's match, and the simulator can't touch the desk's", async () => {
    await expect(db.query("select krikbuzz.undo_ball('demo')")).rejects.toThrow(/simulator/);
    expect((await db.query("select krikbuzz.tick($1) t", [m.id]))[0]!.t).toBe(false);
  });
});
