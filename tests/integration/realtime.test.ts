import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { Db } from "../../server/core/db.ts";
import { createServer } from "../../server/index.ts";
import { PgBus } from "../../server/realtime/bus.ts";
import { bowl, Fan, freshDb, noLlm, range, startServer, until } from "../helpers.ts";

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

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

describe("an instance with no line to the database", () => {
  it("still tells its fans everything, and each thing once", async () => {
    const { lite, db } = await freshDb();
    await db.query("update krikbuzz.matches set next_ball_at = now() + interval '1 day'");
    const said = vi.spyOn(console, "error").mockImplementation(() => {});
    const bus = new PgBus(db, "postgres://nobody@127.0.0.1:1/none"); // nothing answers there
    const deaf = createServer({ db, bus, llm: noLlm });
    await new Promise<void>((r) => deaf.server.listen(0, "127.0.0.1", r));
    const other = await startServer(lite, db);
    const chat = (id: number) => {
      const message = { id, userId: "1", name: "Asha", text: `Message ${id}`, at: new Date().toISOString() };
      return other.bus.publish({ k: "chat", m: "demo", message });
    };
    await chat(1); // before anybody came

    const fan = new Fan(`ws://127.0.0.1:${(deaf.server.address() as any).port}/ws?matchId=demo`);
    await fan.live();
    const heard = (type: string) => fan.events.filter((e) => e.type === type);
    for (const id of [2, 3]) await chat(id);
    await bowl(db, 2);
    await other.bus.publish({ k: "chat-hidden", m: "demo", id: 2 });
    await db.query("select krikbuzz.changed('demo')");
    await fan.until(() => heard("match").length > 0, 2000);
    await wait(1200); // a few more reads of the same list
    expect(heard("chat").map((e) => e.message.id)).toEqual([2, 3]);
    expect(heard("chat-hidden")).toHaveLength(1);
    expect(heard("match")).toHaveLength(1);
    expect(heard("ball")).toHaveLength(2);
    expect(bus.healthy).toBe(false);
    expect(said.mock.calls.filter(([text]) => text.includes("could not listen"))).toHaveLength(1);

    said.mockRestore();
    fan.close();
    await deaf.hub.stop();
    deaf.server.close();
    await other.close();
  });

  it("hangs up when its last fan has been gone for five seconds, and stays awake until then", async () => {
    const { lite, db } = await freshDb();
    const slow: Db = { query: async (...q) => wait(60).then(() => db.query(...q)) as any };
    const awake: Promise<void>[] = [];
    const s = await startServer(lite, slow, noLlm, { stayAwake: (work) => void awake.push(work) });
    const early = new Fan(`${s.ws}?matchId=demo`);
    await new Promise((r) => early.ws.on("open", r));
    await early.gone(); // before the match was even looked up
    const fan = new Fan(`${s.ws}?matchId=demo`);
    await fan.live();
    expect(s.hub.clientCount).toBe(1);
    await until(() => s.bus.healthy);
    fan.close();
    await wait(4000);
    expect(s.bus.healthy).toBe(true);
    await Promise.all(awake);
    expect(awake).toHaveLength(2);
    expect(s.bus.healthy).toBe(false);

    const back = new Fan(`${s.ws}?matchId=demo`);
    await back.live();
    await until(() => s.bus.healthy);
    back.close();
    await s.close();
  }, 15_000);
});
