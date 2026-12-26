import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Db } from "../../server/core/db.ts";
import { bowl, Fan, freshDb, range, startServer, until } from "../helpers.ts";

describe("realtime hub", () => {
  let lite: PGlite, db: Db;
  let a: Awaited<ReturnType<typeof startServer>>, b: typeof a;
  const last = async () => (await db.query("select last_seq from krikbuzz.matches"))[0]!.last_seq as number;

  beforeAll(async () => {
    ({ lite, db } = await freshDb());
    await db.query("update krikbuzz.matches set next_ball_at = now() + interval '1 day'"); // tests bowl by hand
    await bowl(db, 40);
    [a, b] = await Promise.all([startServer(lite, db), startServer(lite, db)]);
  }, 30_000);
  afterAll(async () => {
    await a.close();
    await b.close();
  });

  it("sends every ball to 50 fans on two instances, quickly and in order", async () => {
    const from = await last();
    const fans = range(1, 50).map((i) => new Fan(`${i % 2 ? a.ws : b.ws}?matchId=demo&since=${from}`));
    await Promise.all(fans.map((f) => f.live()));
    const t = Date.now();
    await bowl(db, 1);
    await Promise.all(fans.map((f) => f.until((x) => x.seqs.length === 1)));
    expect(Date.now() - t).toBeLessThan(1000);
    await bowl(db, 9);
    await Promise.all(fans.map((f) => f.until((x) => x.seqs.length === 10)));
    for (const f of fans) expect(f.seqs).toEqual(range(from + 1, from + 10));
    fans.forEach((f) => f.close());
  });

  it("replays exactly what a fan missed, before live balls, even on the other instance", async () => {
    const start = await last();
    const first = new Fan(`${a.ws}?matchId=demo&since=${start}`);
    await first.live();
    await bowl(db, 3);
    await first.until((f) => f.seqs.length === 3);
    await first.gone();
    await bowl(db, 12); // missed while offline
    const again = new Fan(`${b.ws}?matchId=demo&since=${first.seqs.at(-1)}`);
    await bowl(db, 5); // bowled while the replay is running
    await again.until((f) => f.seqs.length >= 17);
    expect([...first.seqs, ...again.seqs]).toEqual(range(start + 1, start + 20));
    again.close();
  });

  it("never leaves a gap when fans join in the middle of a burst", async () => {
    const start = await last();
    const bowling = bowl(db, 60);
    const fans: Fan[] = [];
    for (let i = 0; i < 20; i++) {
      fans.push(new Fan(`${i % 2 ? a.ws : b.ws}?matchId=demo&since=${start - 5}`));
      await new Promise((r) => setTimeout(r, 5));
    }
    await bowling;
    await Promise.all(fans.map((f) => f.until((x) => x.seqs.at(-1) === start + 60)));
    for (const f of fans) expect(f.seqs).toEqual(range(start - 4, start + 60));
    fans.forEach((f) => f.close());
  });

  it("recovers by itself when notifications are lost", async () => {
    const start = await last();
    const fan = new Fan(`${a.ws}?matchId=demo&since=${start}`);
    await fan.live();
    a.bus.drop = (e) => e.k === "ball";
    await bowl(db, 4);
    await fan.until((f) => f.seqs.length === 4, 4000);
    a.bus.drop = () => false;
    expect(fan.seqs).toEqual(range(start + 1, start + 4));
    fan.close();
  });

  it("counts a crowd without telling everyone about each arrival", async () => {
    const from = await last();
    const fans = range(1, 40).map((i) => new Fan(`${i % 2 ? a.ws : b.ws}?matchId=demo&since=${from}`));
    const heard = (f: Fan) => f.events.filter((e) => e.type === "presence").map((e) => e.fans);
    await Promise.all(fans.map((f) => f.until((x) => heard(x).at(-1) === 40)));
    for (const f of fans) expect(heard(f).length).toBeLessThan(8);
    fans.slice(1).forEach((f) => f.close());
    await fans[0]!.until((f) => heard(f).at(-1) === 1);
    fans[0]!.close();
  });

  it("since=0 starts at the first ball of the current match", async () => {
    const [m] = await db.query("select fixture_start_seq s, last_seq l from krikbuzz.matches");
    const fan = new Fan(`${a.ws}?matchId=demo&since=0`);
    await fan.live();
    expect(fan.seqs).toEqual(range(m!.s, m!.l));
    fan.close();
  });

  it("closes a socket for a match that does not exist", async () => {
    const fan = new Fan(`${a.ws}?matchId=nope&since=0`);
    const code = await new Promise((r) => fan.ws.on("close", r));
    expect(code).toBe(4404);
  });

  it("bowls the ball itself if the simulator has stalled", async () => {
    const start = await last();
    const fan = new Fan(`${a.ws}?matchId=demo&since=${start}`);
    await fan.live();
    await db.query("update krikbuzz.matches set next_ball_at = now() - interval '5 seconds'");
    await fan.until((f) => f.seqs.length >= 1, 4000);
    await db.query("update krikbuzz.matches set next_ball_at = now() + interval '1 day'");
    expect(fan.seqs[0]).toBe(start + 1);
    fan.close();
    await until(() => a.hub.clientCount === 0);
  });
});
