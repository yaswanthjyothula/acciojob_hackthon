import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Db } from "../../server/core/db.ts";
import { bowl, Fan, freshDb, http, startServer } from "../helpers.ts";

/** One test per line of the "Required contract" and each mandatory rule in the brief. */
describe("required contract", () => {
  let lite: PGlite, db: Db, s: Awaited<ReturnType<typeof startServer>>;
  let call: ReturnType<typeof http>;
  let fan: string;
  let admin: string;
  let n = 0;
  const newFan = async () =>
    (await call("POST", "/api/auth/signup", { email: `fan${++n}@test.dev`, password: "test-pass-1", name: `Fan ${n}` }))
      .body.token as string;
  const next = async () =>
    (await call("GET", "/api/matches")).body.matches[0].nextOver as { innings: number; over: number };

  beforeAll(async () => {
    ({ lite, db } = await freshDb(0.3));
    await db.query("update krikbuzz.matches set next_ball_at = now() + interval '1 day'");
    await bowl(db, 20);
    s = await startServer(lite, db);
    call = http(s.url);
    fan = await newFan();
    await call("POST", "/api/auth/signup", { email: "boss@test.dev", password: "test-pass-1", name: "Boss" });
    await db.query("update krikbuzz.users set role = 'admin' where email = 'boss@test.dev'");
    admin = (await call("POST", "/api/auth/login", { email: "boss@test.dev", password: "test-pass-1" })).body.token;
  }, 30_000);
  afterAll(() => s.close());

  it("GET /api/health", async () => {
    expect((await call("GET", "/api/health")).body).toEqual({ status: "ok" });
  });

  it("sign up and log in return a token and user, never the password", async () => {
    const up = await call("POST", "/api/auth/signup", {
      email: "New@Test.dev",
      password: "test-pass-1",
      name: "New Fan",
    });
    expect(up.status).toBe(201);
    expect(up.body).toMatchObject({
      token: expect.any(String),
      user: { email: "new@test.dev", name: "New Fan", role: "fan" },
    });
    const inn = await call("POST", "/api/auth/login", { email: "new@test.dev", password: "test-pass-1" });
    expect(inn.status).toBe(200);
    expect(JSON.stringify(inn.body)).not.toMatch(/scrypt|password/);
    expect((await call("POST", "/api/auth/login", { email: "new@test.dev", password: "wrong-pass" })).status).toBe(401);
    expect(
      (await call("POST", "/api/auth/signup", { email: "new@test.dev", password: "test-pass-1", name: "Again" }))
        .status,
    ).toBe(409);
    expect((await call("POST", "/api/auth/signup", { email: "bad", password: "test-pass-1", name: "X" })).status).toBe(
      400,
    );
  });

  it("nobody can sign up as an admin", async () => {
    const r = await call("POST", "/api/auth/signup", {
      email: "sneaky@test.dev",
      password: "test-pass-1",
      name: "S",
      role: "admin",
    });
    expect(r.body.user.role).toBe("fan");
  });

  it("GET balls returns every ball after since, in order", async () => {
    const all = (await call("GET", "/api/matches/demo/balls?since=0")).body.balls;
    expect(all.map((b: any) => b.seq)).toEqual(all.map((_: any, i: number) => i + 1));
    const some = (await call("GET", "/api/matches/demo/balls?since=12")).body.balls;
    expect(some[0].seq).toBe(13);
    expect(some.at(-1).seq).toBe(20);
    expect((await call("GET", "/api/matches/demo/balls?since=20")).body.balls).toEqual([]);
    expect(all.every((b: any) => b.type === "ball" && b.commentary.length > 5)).toBe(true);
    expect((await call("GET", "/api/matches/nope/balls?since=0")).status).toBe(404);
    expect((await call("GET", "/api/matches/demo/balls?since=x")).status).toBe(400);
  });

  it("simulate is admin only", async () => {
    expect((await call("POST", "/api/matches/demo/simulate")).status).toBe(401);
    expect((await call("POST", "/api/matches/demo/simulate", {}, fan)).status).toBe(403);
    expect((await call("POST", "/api/matches/demo/simulate", {}, admin)).body).toMatchObject({ bowled: 1 });
    expect((await call("POST", "/api/matches/demo/simulate", {}, "not.a.token")).status).toBe(401);
  });

  it("losing the admin role takes effect at once", async () => {
    await db.query("update krikbuzz.users set role = 'fan' where email = 'boss@test.dev'");
    expect((await call("POST", "/api/matches/demo/simulate", {}, admin)).status).toBe(403);
    await db.query("update krikbuzz.users set role = 'admin' where email = 'boss@test.dev'");
  });

  it("predictions: one per over, locked once it starts, scored after it", async () => {
    const o = await next();
    const [x, y, z] = await Promise.all([newFan(), newFan(), newFan()]);
    const at = "/api/matches/demo/predictions";
    expect((await call("POST", at, { ...o, bucket: "0-5" })).status).toBe(401);
    expect((await call("POST", at, { ...o, bucket: "5-9" }, x)).status).toBe(400);
    expect((await call("POST", at, { ...o, bucket: "0-5" }, x)).status).toBe(201);
    expect((await call("POST", at, { ...o, bucket: "6-10" }, y)).status).toBe(201);
    expect((await call("POST", at, { ...o, bucket: "11+" }, z)).status).toBe(201);
    // Ten at once from the same fan: the database lets none of them through.
    const again = await Promise.all(Array.from({ length: 10 }, () => call("POST", at, { ...o, bucket: "11+" }, x)));
    expect(again.map((r) => r.status)).toEqual(Array(10).fill(409));

    while ((await next()).over === o.over) await bowl(db, 1);
    const late = await call("POST", at, { ...o, bucket: "0-5" }, await newFan());
    expect(late.status).toBe(409);
    expect(late.body.code).toBe("locked");

    let done: any;
    while (!done) done = (await bowl(db, 1)).find((b) => b.overDone);
    const [{ r: runs }] = (await db.query(
      "select sum(runs_bat + extras)::int r from krikbuzz.balls where fixture = $1 and innings = $2 and over_no = $3",
      [done.fixture, o.innings, o.over],
    )) as [any];
    const right = runs <= 5 ? 0 : runs <= 10 ? 1 : 2;
    const points = await Promise.all(
      [x, y, z].map(async (t) => (await call("GET", "/api/matches/demo/leaderboard", undefined, t)).body.me.points),
    );
    expect(points).toEqual([0, 1, 2].map((i) => [10, 3, 0][Math.abs(i - right)]));
    const board = (await call("GET", "/api/matches/demo/leaderboard")).body.leaderboard;
    expect(board[0]).toMatchObject({ rank: 1, points: 10, exact: 1 });
  });

  it("chat reaches other fans live", async () => {
    const watcher = new Fan(`${s.ws}?matchId=demo&since=0`);
    await watcher.live();
    const r = await call("POST", "/api/matches/demo/chat", { text: "What a shot!" }, await newFan());
    expect(r.status).toBe(201);
    await watcher.until((f) => f.events.some((e) => e.type === "chat" && e.message.text === "What a shot!"));
    watcher.close();
    expect((await call("POST", "/api/matches/demo/chat", { text: "hi" })).status).toBe(401);
  });

  it("chat allows 5 messages in 10 seconds, even when they arrive together", async () => {
    const t = await newFan();
    const all = await Promise.all(
      Array.from({ length: 8 }, (_, i) => call("POST", "/api/matches/demo/chat", { text: `ball ${i}` }, t)),
    );
    expect(all.map((r) => r.status).sort()).toEqual([201, 201, 201, 201, 201, 429, 429, 429]);
    expect(Number(all.find((r) => r.status === 429)!.headers.get("retry-after"))).toBeGreaterThan(0);
  });

  it("chat blocks abuse with 422 and does not store it", async () => {
    const r = await call("POST", "/api/matches/demo/chat", { text: "you are a stupid idiot" }, await newFan());
    expect(r.status).toBe(422);
    const { messages } = (await call("GET", "/api/matches/demo/chat")).body;
    expect(messages.some((m: any) => m.text.includes("idiot"))).toBe(false);
  });

  it("ask answers from stored data and refuses the rest", async () => {
    const top = await call("POST", "/api/matches/demo/ask", { question: "who is the top scorer?" }, fan);
    const [best] =
      await db.query(`select p.name, b.runs from krikbuzz.batting b join krikbuzz.players p on p.id = b.player_id
      where fixture = (select fixture from krikbuzz.matches) order by runs desc limit 1`);
    expect(top.body.answer).toContain(best!.name);
    expect(top.body.answer).toContain(String(best!.runs));
    const no = await call("POST", "/api/matches/demo/ask", { question: "Who won the 2011 World Cup?" }, fan);
    expect(no.body).toMatchObject({ refused: true });
    expect((await call("POST", "/api/matches/demo/ask", {}, fan)).status).toBe(400);
  });

  it("the wicket hook is hidden from anyone without the secret", async () => {
    expect((await call("POST", "/api/internal/wicket", { matchId: "demo", seq: 1 })).status).toBe(404);
  });

  it("push refuses addresses that are not browser push services", async () => {
    const subscription = { endpoint: "https://169.254.169.254/latest", keys: { p256dh: "a", auth: "b" } };
    expect((await call("POST", "/api/matches/demo/push", { subscription })).status).toBe(400);
  });
});
