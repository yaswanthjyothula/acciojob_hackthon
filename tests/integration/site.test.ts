import { createHmac, randomUUID } from "node:crypto";
import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Db } from "../../server/core/db.ts";
import { isInside, type Answer } from "../../server/site/hooks.ts";
import { bowl, freshDb, http, startServer } from "../helpers.ts";

/** The public pages' requests, practice matches, API keys, webhooks, the status page and the files other apps read. */
describe("site", () => {
  let lite: PGlite;
  let db: Db;
  let s: Awaited<ReturnType<typeof startServer>>;
  let call: ReturnType<typeof http>;
  let n = 0;
  let hook: string;
  let owner: string;
  let admin: string;
  let fan: string;
  let reply: () => Answer = () => ({ code: 200, text: "ok" });
  const posts: { url: string; body: string; headers: Record<string, string> }[] = [];
  const person = async (role = "fan") => {
    const { body } = await call("POST", "/api/auth/signup", {
      email: `p${++n}@test.dev`,
      password: "test-pass-1",
      name: `${role} ${n}`,
    });
    if (role !== "fan") await db.query("update krikbuzz.users set role = $2 where id = $1", [body.user.id, role]);
    return body.token as string;
  };
  const press = async (id: string, a: object, token: string) =>
    call(
      "POST",
      `/api/studio/matches/${id}/score`,
      {
        actions: [
          {
            id: randomUUID(),
            after: (await db.query("select last_seq from krikbuzz.matches where id = $1", [id]))[0]!.last_seq,
            ...a,
          },
        ],
      },
      token,
    );
  const internal = async (path: string, body: object = {}) =>
    (
      await fetch(`${s.url}/api/internal/${path}`, {
        method: "POST",
        headers: { "x-hook-secret": hook },
        body: JSON.stringify(body),
      })
    ).json() as any;
  beforeAll(async () => {
    ({ lite, db } = await freshDb(0.3));
    await db.query("update krikbuzz.matches set next_ball_at = now() + interval '1 day'");
    await bowl(db, 30);
    s = await startServer(lite, db, undefined, {
      send: async (url, body, headers) => {
        posts.push({ url, body, headers });
        return reply();
      },
    });
    call = http(s.url);
    hook = (await db.query("select value from krikbuzz.config where key = 'hook_secret'"))[0]!.value;
    owner = await person("owner");
    admin = await person("admin");
    fan = await person();
  }, 30_000);
  afterAll(() => s.close());

  it("gives any fan a desk to practise on, and keeps the pages about the whole site shut", async () => {
    expect((await call("GET", "/api/me", undefined, fan)).body.user.studio).toBe(false);
    const { status, body } = await call("POST", "/api/studio/practice", {}, fan);
    expect(status).toBe(201);
    expect((await call("GET", "/api/me", undefined, fan)).body.user.studio).toBe(true);
    expect((await press(body.id, { kind: "ball", ball: { bat: 4 } }, fan)).status).toBe(200);
    expect((await call("GET", `/api/matches/${body.id}`)).body.match.score.runs).toBe(4); // open to anyone with the link
    expect((await call("GET", "/api/matches")).body.matches.map((m: any) => m.id)).not.toContain(body.id); // but not listed
    for (const page of ["people", "chat", "data", "health", "inbox"])
      expect((await call("GET", `/api/studio/${page}`, undefined, fan)).status, page).toBe(403);
  });

  it("puts what people write in the owner's inbox", async () => {
    const ask = { name: "Asha", email: "asha@club.test", message: "How do I add a scorer?" };
    expect((await call("POST", "/api/site/support", ask)).status).toBe(201);
    for (const wrong of [{ email: "nope" }, { name: "" }, { message: "" }])
      expect((await call("POST", "/api/site/support", { ...ask, ...wrong })).status, JSON.stringify(wrong)).toBe(400);
    const [question] = (await call("GET", "/api/studio/inbox", undefined, owner)).body.items;
    expect(question).toMatchObject({
      kind: "support",
      name: "Asha",
      email: "asha@club.test",
      detail: { Message: "How do I add a scorer?" },
    });
    expect((await call("GET", "/api/studio/inbox", undefined, admin)).body.items[0].email).not.toContain("asha"); // the public test admin sees no addresses
    expect((await call("POST", `/api/studio/inbox/${question.id}`, { done: true }, owner)).status).toBe(200);
  });

  it("lets people choose their emails, and anyone stop them", async () => {
    const me = await call("GET", "/api/me", undefined, fan);
    const email = me.body.user.email;
    expect((await call("GET", "/api/site/email-choices")).status).toBe(401);
    expect((await call("GET", "/api/site/email-choices", undefined, fan)).body).toEqual({
      email,
      product: false,
      changelog: false,
    });
    expect((await call("PUT", "/api/site/email-choices", { product: true, changelog: true }, fan)).body).toMatchObject({
      product: true,
      changelog: true,
    });
    expect((await call("POST", "/api/site/unsubscribe", { email })).body).toEqual({ product: false, changelog: false });
    expect((await call("GET", "/api/site/email-choices", undefined, fan)).body).toMatchObject({ product: false });
    expect((await call("POST", "/api/site/unsubscribe", { email: "stranger@test.dev" })).body).toEqual({
      product: false,
      changelog: false,
    }); // says nothing about who is known
    expect((await call("PUT", "/api/site/email-choices", { product: true, token: "forged" })).status).toBe(400);
  });

  it("makes API keys that act for their owner until they are revoked", async () => {
    const { id, key } = (await call("POST", "/api/studio/keys", { name: "Scoreboard" }, admin)).body;
    expect(key).toMatch(/^kb_/);
    expect(JSON.stringify((await db.query("select * from krikbuzz.api_keys"))[0])).not.toContain(key);
    expect((await call("GET", "/api/me", undefined, key)).body.user.role).toBe("admin");
    expect((await call("GET", "/api/studio/overview", undefined, key)).status).toBe(200);
    expect((await call("POST", "/api/studio/keys", { name: "Another" }, key)).status).toBe(403); // a key can't make keys
    expect((await call("GET", "/api/studio/keys", undefined, admin)).body.keys[0]).toMatchObject({
      id,
      name: "Scoreboard",
      start: key.slice(0, 7),
      usedAt: expect.anything(),
    });
    expect((await call("DELETE", `/api/studio/keys/${id}`, undefined, fan)).status).toBe(404);
    expect((await call("DELETE", `/api/studio/keys/${id}`, undefined, admin)).status).toBe(200);
    expect((await call("GET", "/api/me", undefined, key)).status).toBe(401);
  });

  describe("webhooks", () => {
    const connect = (over: object, token = admin) =>
      call(
        "POST",
        "/api/studio/hooks",
        { kind: "webhook", url: "https://example.com/cricket", events: ["wicket", "over"], ...over },
        token,
      );

    it("won't send to our own network or an address of the wrong kind", async () => {
      for (const url of [
        "http://example.com",
        "https://127.0.0.1/x",
        "https://[::1]/x",
        "https://localhost/x",
        "https://a:b@example.com",
        "https://example.com:8443/x",
        "example.com",
      ])
        expect((await connect({ url })).status, url).toBe(400);
      expect((await connect({ kind: "slack" })).status).toBe(400);
      expect((await connect({ events: [] })).status).toBe(400);
      for (const ip of [
        "10.1.2.3",
        "127.0.0.1",
        "169.254.169.254",
        "172.20.0.1",
        "192.168.1.1",
        "::1",
        "fd00::1",
        "::ffff:10.0.0.1",
        "::ffff:169.254.169.254",
        "0.0.0.0",
      ])
        expect(isInside(ip), ip).toBe(true);
      for (const ip of ["93.184.216.34", "2606:2800:220:1:248:1893:25c8:1946"]) expect(isInside(ip), ip).toBe(false);
    });

    it("signs each event, tries again after a failure, and forgets a ball that was taken back", async () => {
      const { id } = (await call("POST", "/api/studio/practice", {}, admin)).body;
      const { id: hookId, secret } = (await connect({ matchId: id })).body;
      const slack = (
        await connect({
          kind: "slack",
          url: "https://hooks.slack.com/services/T0/B0/secret",
          matchId: id,
          events: ["wicket"],
        })
      ).body;
      const shown = JSON.stringify((await call("GET", "/api/studio/hooks", undefined, admin)).body);
      expect(shown).not.toContain(secret);
      expect(shown).not.toContain("services/T0");

      const d = (await call("GET", `/api/studio/matches/${id}`, undefined, admin)).body.desk;
      reply = () => ({ code: 500, text: "down" });
      await press(
        id,
        { kind: "ball", ball: { bat: 0, wicket: "bowled", nextBatter: d.sides?.[d.batting]?.[2]?.id ?? "hyd-3" } },
        admin,
      );
      expect(await internal("deliver")).toEqual({ sent: 2 });
      const mine = posts.find((p) => p.url.includes("example.com"))!;
      const event = JSON.parse(mine.body);
      expect(event).toMatchObject({ event: "wicket", match: { id }, ball: { wicket: { kind: "bowled" } } });
      const { t, v1 } = Object.fromEntries(mine.headers["krikbuzz-signature"]!.split(",").map((p) => p.split("=")));
      expect(v1).toBe(createHmac("sha256", secret).update(`${t}.${mine.body}`).digest("hex"));
      expect(JSON.parse(posts.find((p) => p.url.includes("slack"))!.body).text).toMatch(
        /^Wicket! .*<.*\/match\/.*\|Open the match>$/,
      );

      expect(
        (await call("GET", `/api/studio/hooks/${hookId}/deliveries`, undefined, admin)).body.deliveries[0],
      ).toMatchObject({ state: "waiting", tries: 1, code: 500 });
      expect(await internal("deliver")).toEqual({ sent: 0 }); // not due yet
      reply = () => ({ code: 204, text: "" });
      await db.query("update krikbuzz.deliveries set next_try = now() - interval '1 second'");
      expect(await internal("deliver")).toEqual({ sent: 2 });
      expect(
        (await call("GET", `/api/studio/hooks/${hookId}/deliveries`, undefined, admin)).body.deliveries[0],
      ).toMatchObject({ state: "sent", tries: 2 });

      // A wicket the scorer undoes before it is sent never reaches anyone.
      posts.length = 0;
      await press(id, { kind: "ball", ball: { bat: 0, wicket: "bowled", nextBatter: "hyd-4" } }, admin);
      await press(id, { kind: "undo" }, admin);
      await internal("deliver");
      expect(posts).toEqual([]);

      expect((await call("POST", `/api/studio/hooks/${slack.id}/test`, {}, admin)).body).toMatchObject({
        state: "sent",
      });
      expect((await call("DELETE", `/api/studio/hooks/${hookId}`, undefined, fan)).status).toBe(404);
      expect((await call("DELETE", `/api/studio/hooks/${hookId}`, undefined, admin)).status).toBe(200);
    });
  });

  it("only takes orders from its own database", async () => {
    for (const path of ["deliver", "check", "wicket"])
      expect((await call("POST", `/api/internal/${path}`, {})).status, path).toBe(404);
  });

  it("measures itself, and calls two missed checks in a row an incident", async () => {
    await db.query(
      "insert into krikbuzz.checks (at, feed, web_ms, api_ms, db_ms, hooks) select now() - i * interval '5 minutes', true, 40, 20, 3, true from generate_series(5, 9) i",
    );
    // Two that nobody answered, from before the site was up for the first time.
    await db.query(
      "insert into krikbuzz.checks (at, feed) values (now() - interval '3 hours', true), (now() - interval '175 minutes', true)",
    );
    for (const min of [20, 15])
      await db.query(
        "insert into krikbuzz.checks (at, feed) values (now() - make_interval(mins => $1), true) on conflict (at) do update set web_ms = null, api_ms = null, db_ms = null",
        [min],
      );
    await db.query(
      "insert into krikbuzz.checks (at, feed, web_ms, api_ms, db_ms, hooks) values (now() - interval '1 minute', true, 40, 20, 3, true)",
    );
    const { body } = await call("GET", "/api/site/status");
    expect(body.parts.map((p: any) => [p.id, p.now])).toEqual([
      ["web", "ok"],
      ["api", "ok"],
      ["database", "ok"],
      ["feed", "ok"],
      ["webhooks", "ok"],
    ]);
    expect(body.parts[0].days.at(-1).checks).toBeGreaterThan(body.parts[0].days.at(-1).good);
    expect(body.incidents.find((i: any) => i.part === "API")).toMatchObject({ until: expect.anything(), minutes: 10 });
    expect(body.incidents.some((i: any) => i.part === "Live feed")).toBe(false);
    expect(body.incidents.filter((i: any) => i.part === "API")).toHaveLength(1);
    expect(Date.now() - Date.parse(body.since)).toBeLessThan(60 * 60_000);
  });

  it("keeps every finished demo match open, and turns them into a league", async () => {
    const at = async () =>
      (await db.query("select fixture, innings, phase from krikbuzz.matches where id = 'demo'"))[0]!;
    const start = (await at()).fixture as number;
    expect((await call("GET", `/api/matches/demo/results/${start}`)).status).toBe(404); // still being played
    while ((await at()).fixture === start) await bowl(db, 20);

    const { status, body } = await call("GET", `/api/matches/demo/results/${start}`);
    expect(status).toBe(200);
    expect(body.match).toMatchObject({ id: "demo", fixture: start, status: "finished", nextOver: null });
    expect(body.innings.map((i: any) => i.done)).toEqual([true, true]);
    const [first, second] = body.innings;
    expect(body.match.score).toEqual(second.score);
    expect(body.match.first).toEqual({ team: first.batting, score: first.score });
    expect(body.balls.at(-1).score.runs).toBe(second.score.runs);
    expect(body.balls.every((b: any) => b.fixture === start)).toBe(true);

    const league = (await call("GET", "/api/site/league")).body;
    expect(league).toMatchObject({ season: 1, played: 1, of: 12, champion: null });
    expect(league.table).toHaveLength(4);
    expect(league.results[0]).toMatchObject({ fixture: start, result: body.match.result, at: expect.anything() });
    const won = second.score.runs > first.score.runs ? second.batting : first.batting;
    if (second.score.runs !== first.score.runs)
      expect(league.table[0]).toMatchObject({ team: { id: won.id }, played: 1, won: 1, points: 2 });

    for (const odd of ["0", "-1", "1.5", "99999999999", "x"])
      expect((await call("GET", `/api/matches/demo/results/${odd}`)).status, odd).toBe(404);
    const page = await (await fetch(`${s.url}/match/demo/${start}`)).text();
    expect(page).toContain(`${body.match.result}. See the full scorecard.`);
    expect(page).toContain(`/match/demo/${start}"`);
  });

  it("says a request is wrong when it holds text no database can keep", async () => {
    const odd = "a\u0000b";
    expect((await call("GET", `/api/matches/${encodeURIComponent(odd)}`)).status).toBe(400);
    expect((await call("POST", "/api/auth/login", { email: `${odd}@test.dev`, password: "x" })).status).toBeLessThan(
      500,
    );
    const team = await call("POST", "/api/studio/teams", { name: odd, short: "ODD", colour: "#3ddc97" }, fan);
    expect(team).toMatchObject({ status: 400, body: { error: "That request isn't valid." } });
  });

  it("gives a link preview the score, with team names made safe", async () => {
    await db.query(
      "update krikbuzz.teams set name = 'Mumbai <b>\"Monsoon\"</b>' where id = (select batting_team from krikbuzz.innings i join krikbuzz.matches m on m.id = i.match_id and m.fixture = i.fixture and m.innings = i.innings where m.id = 'demo')",
    );
    const res = await fetch(`${s.url}/match/demo`, { headers: { "x-forwarded-proto": "https" } });
    const page = await res.text();
    const { match } = (await call("GET", "/api/matches/demo")).body;
    expect(res.headers.get("content-type")).toContain("text/html");
    expect(page).toContain(
      `<meta property="og:title" content="Mumbai &lt;b&gt;&quot;Monsoon&quot;&lt;/b&gt; ${match.score.runs}/${match.score.wickets} (${match.score.overs} overs)">`,
    );
    expect(page).toContain(`<meta property="og:url" content="https://${new URL(s.url).host}/match/demo">`);
    expect((await fetch(`${s.url}/match/nothing-here`)).status).toBe(404);
  });

  it("writes a scorecard for spreadsheets and a calendar of fixtures", async () => {
    const csv = await (await fetch(`${s.url}/api/matches/demo/scorecard.csv`)).text();
    expect(csv.split("\r\n")[0]).toContain('"innings","team","kind","player"');
    expect(csv).toContain('"batting"');
    expect(csv).toContain('"total"');
    await call(
      "POST",
      "/api/studio/matches",
      {
        home: "hyd",
        away: "mum",
        overs: 20,
        title: "Final, day 1",
        venue: "Uppal; gate 2",
        startsAt: "2030-01-05T14:00:00Z",
      },
      admin,
    );
    const ics = await fetch(`${s.url}/api/matches/calendar.ics`);
    const text = await ics.text();
    expect(ics.headers.get("content-type")).toContain("text/calendar");
    expect(text).toContain("DTSTART:20300105T140000Z");
    expect(text).toContain("SUMMARY:Final\\, day 1");
    expect(text).toContain("LOCATION:Uppal\\; gate 2");
    expect(text.split("\r\n").every((l) => Buffer.byteLength(l) <= 75)).toBe(true);
  });

  it("counts real things for the home page", async () => {
    const { body } = await call("GET", "/api/site/facts");
    expect(body.balls).toBeGreaterThan(30);
    expect(body.teams).toHaveLength(4);
  });

  it("shows every table to an admin without anything secret in it", async () => {
    const { tables } = (await call("GET", "/api/studio/data", undefined, admin)).body;
    for (const t of tables) {
      const { status, body } = await call("GET", `/api/studio/data/${t.name}`, undefined, admin);
      expect(status, t.name).toBe(200);
      expect(JSON.stringify(body.rows), t.name).not.toMatch(/scrypt|whsec_|https:\/\/hooks|"hash"/);
    }
    expect(tables.map((t: any) => t.name)).toEqual(
      expect.arrayContaining(["requests", "api_keys", "hooks", "deliveries", "checks"]),
    );
  });
});
