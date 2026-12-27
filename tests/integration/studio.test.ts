import { randomUUID } from "node:crypto";
import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Db } from "../../server/core/db.ts";
import { parseRoster } from "../../shared/roster.ts";
import type { Desk } from "../../shared/desk.ts";
import { bowl, Fan, freshDb, http, startServer } from "../helpers.ts";

/** The owner's side over real HTTP and WebSockets: who may do what, and that fans see it at once. */
describe("studio", () => {
  let lite: PGlite;
  let db: Db;
  let s: Awaited<ReturnType<typeof startServer>>;
  let call: ReturnType<typeof http>;
  let n = 0;
  let owner: string, admin: string, other: string, fan: string;
  const PASS = "test-pass-1";
  const person = async (role = "fan") => {
    const email = `person${++n}@test.dev`;
    const { body } = await call("POST", "/api/auth/signup", { email, password: PASS, name: `${role} ${n}` });
    if (role !== "fan") await db.query("update krikbuzz.users set role = $2 where id = $1", [body.user.id, role]);
    return { token: body.token as string, id: body.user.id as string, email };
  };
  const make = async (token = admin, over: object = {}) =>
    (
      await call(
        "POST",
        "/api/studio/matches",
        { title: "Sunday final", home: "hyd", away: "mum", overs: 5, venue: "Gachibowli", ...over },
        token,
      )
    ).body.id as string;
  const desk = async (id: string, token = admin) =>
    (await call("GET", `/api/studio/matches/${id}`, undefined, token)).body.desk as Desk;
  const press = async (id: string, a: object, token = admin) => {
    const seq = (await db.query("select last_seq from krikbuzz.matches where id = $1", [id]))[0]!.last_seq;
    return call(
      "POST",
      `/api/studio/matches/${id}/score`,
      { actions: [{ id: randomUUID(), after: seq, ...a }] },
      token,
    );
  };
  const begin = async (id: string, token = admin) => {
    await press(id, { kind: "toss", winner: "mum", choice: "bowl" }, token);
    return press(id, { kind: "start", striker: "hyd-1", nonStriker: "hyd-2", bowler: "mum-8" }, token);
  };

  beforeAll(async () => {
    ({ lite, db } = await freshDb(0.3));
    await db.query("update krikbuzz.matches set next_ball_at = now() + interval '1 day'");
    await bowl(db, 5);
    s = await startServer(lite, db);
    call = http(s.url);
    owner = (await person("owner")).token;
    admin = (await person("admin")).token;
    other = (await person("admin")).token;
    fan = (await person()).token;
  }, 30_000);
  afterAll(() => s.close());

  it("keeps strangers out, and shows a fan nothing that belongs to somebody else", async () => {
    const id = await make();
    const pages = ["overview", "matches", "teams", "people", "chat", "data", "health", "activity", `matches/${id}`];
    for (const p of pages) {
      expect((await call("GET", `/api/studio/${p}`)).status, p).toBe(401);
      expect((await call("GET", `/api/studio/${p}`, undefined, admin)).status, p).toBe(200);
    }
    for (const p of ["people", "chat", "data", "health"])
      expect((await call("GET", `/api/studio/${p}`, undefined, fan)).status, p).toBe(403);
    expect((await call("GET", `/api/studio/matches/${id}`, undefined, fan)).status).toBe(404);
    expect((await press(id, { kind: "toss", winner: "mum", choice: "bowl" }, fan)).status).toBe(404);
    const over = (await call("GET", "/api/studio/overview", undefined, fan)).body;
    expect(over).toMatchObject({ matches: [], activity: [], today: null });
    expect((await call("GET", "/api/studio/matches", undefined, fan)).body.matches).toEqual([]);

    const theirs = (
      await call(
        "POST",
        "/api/studio/teams",
        { name: "Admin XI", short: "ADM", colour: "#3ddc97", players: [{ name: "A" }, { name: "B" }] },
        admin,
      )
    ).body.id;
    const seen = (await call("GET", "/api/studio/teams", undefined, fan)).body.teams;
    expect(seen.map((t: any) => t.builtIn)).toEqual([true, true, true, true]);
    const borrowed = await call(
      "POST",
      "/api/studio/matches",
      { home: theirs, away: "mum", overs: 5, title: "x" },
      fan,
    );
    expect(borrowed).toMatchObject({ status: 400, body: { error: "Choose both teams." } });
    expect(
      (await call("PATCH", `/api/studio/teams/${theirs}`, { name: "Mine", short: "ADM", colour: "#3ddc97" }, fan))
        .status,
    ).toBe(403);
  });

  it("lets anybody run their own match, with their own teams and scorers", async () => {
    const me = await person();
    const side = async (name: string, short: string) =>
      (
        await call(
          "POST",
          "/api/studio/teams",
          { name, short, colour: "#3ddc97", players: ["One", "Two", "Three"].map((x) => ({ name: `${x} ${short}` })) },
          me.token,
        )
      ).body.id as string;
    const [home, away] = [await side("Lane Lions", "LAN"), await side("Park Panthers", "PAR")];
    const { status, body } = await call(
      "POST",
      "/api/studio/matches",
      { title: "Street final", home, away, overs: 2 },
      me.token,
    );
    expect(status).toBe(200);
    const id = body.id as string;

    // The link works for anyone, and nothing else gives the match away.
    expect((await call("GET", `/api/matches/${id}`)).body.match).toMatchObject({
      title: "Street final",
      practice: false,
    });
    const listed = async () => (await call("GET", "/api/matches")).body.matches.some((m: any) => m.id === id);
    expect(await listed()).toBe(false);
    expect((await call("GET", "/api/site/facts")).body.teams.map((t: any) => t.name)).not.toContain("Lane Lions");

    // They are the scorer of it, and can add another.
    const d = await desk(id, me.token);
    const [bat, field] = [d.squads[home]!, d.squads[away]!];
    await press(id, { kind: "toss", winner: home, choice: "bat" }, me.token);
    await press(id, { kind: "start", striker: bat[0]!.id, nonStriker: bat[1]!.id, bowler: field[2]!.id }, me.token);
    expect((await press(id, { kind: "ball", ball: { bat: 4 } }, me.token)).body.desk.score.runs).toBe(4);
    const friend = await person();
    await call("POST", `/api/studio/matches/${id}/scorers`, { email: friend.email }, me.token);
    expect((await press(id, { kind: "ball", ball: { bat: 1 } }, friend.token)).body.desk.score.runs).toBe(5);

    // Only an admin can put it in front of everybody.
    const list = (to: boolean, token: string) =>
      call("POST", `/api/studio/matches/${id}/listing`, { listed: to }, token);
    expect((await list(true, friend.token)).status).toBe(403);
    expect((await list(true, fan)).status).toBe(404);
    expect((await list(true, me.token)).body).toEqual({ listing: "asked" });
    expect(await listed()).toBe(false);
    const asked = (await call("GET", "/api/studio/matches", undefined, other)).body.matches;
    expect(asked.find((m: any) => m.id === id)).toMatchObject({
      listing: "asked",
      createdBy: "fan " + me.email.match(/\d+/)![0],
    });
    expect((await list(true, other)).body).toEqual({ listing: "public" });
    expect(await listed()).toBe(true);
    expect((await call("GET", "/api/site/facts")).body.teams.map((t: any) => t.name)).toContain("Lane Lions");
    expect((await list(true, me.token)).body).toEqual({ listing: "public" }); // asking again doesn't take it down
    expect((await list(false, me.token)).body).toEqual({ listing: "link" });
    expect(await listed()).toBe(false);

    const practice = (await call("POST", "/api/studio/practice", {}, me.token)).body.id;
    expect((await call("POST", `/api/studio/matches/${practice}/listing`, { listed: true }, other)).status).toBe(409);
  });

  it("shows the public test admin nothing that isn't public anyway", async () => {
    const guest = await person("admin");
    await db.query("update krikbuzz.users set shared = true where id = $1", [guest.id]);
    const me = await person();
    await db.query("update krikbuzz.users set name = 'Quiet Organiser' where id = $1", [me.id]);
    const team = (
      await call(
        "POST",
        "/api/studio/teams",
        {
          name: "Family Eleven",
          short: "FAM",
          colour: "#22aa66",
          players: [{ name: "Little Asha" }, { name: "Ravi" }],
        },
        me.token,
      )
    ).body.id;
    const hidden = await make(me.token, { title: "Family match", home: team });
    const asked = await make(me.token, { title: "Street final", listed: true });
    await call("POST", `/api/matches/${hidden}/chat`, { text: "Only for cousins" }, fan);
    await call("POST", `/api/matches/${hidden}/ask`, { question: "How did cousin Ravi do?" });
    await call("POST", "/api/site/support", {
      email: "someone@test.dev",
      name: "Private Person",
      message: "My phone is 1",
    });

    const pages = async (token: string) => {
      const tables = (await call("GET", "/api/studio/data", undefined, token)).body.tables.map((t: any) => t.name);
      const paths = ["overview", "matches", "teams", "activity", "people", "chat", "health", "inbox"];
      const all = [...paths, "people?search=quiet", ...tables.map((t: string) => `data/${t}`)];
      return Promise.all(all.map(async (p) => [p, await call("GET", `/api/studio/${p}`, undefined, token)] as const));
    };
    const secrets = [hidden, "Family", "Little Asha", "Quiet Organiser", "cousin", "Private Person", "My phone"];
    for (const [page, { status, body }] of await pages(guest.token)) {
      expect(status, page).toBe(200);
      for (const secret of secrets) expect(JSON.stringify(body), `${page}: ${secret}`).not.toContain(secret);
    }
    const trusted = JSON.stringify((await pages(admin)).map(([, r]) => r.body));
    for (const secret of secrets) expect(trusted).toContain(secret); // so the check above can't pass by accident
    for (const p of [hidden, `${hidden}/export`])
      expect((await call("GET", `/api/studio/matches/${p}`, undefined, guest.token)).status).toBe(404);

    // What it makes itself isn't put in front of everybody, unless whoever is using it says so.
    const listing = async (over: object) =>
      (await call("GET", `/api/studio/matches/${await make(guest.token, over)}`, undefined, guest.token)).body.listing;
    expect([await listing({}), await listing({ listed: true })]).toEqual(["link", "public"]);

    // It can answer somebody who asks for a place, but not take down what is up.
    const list = (listed: boolean) => call("POST", `/api/studio/matches/${asked}/listing`, { listed }, guest.token);
    expect((await list(true)).body.listing).toBe("public");
    expect((await list(false)).status).toBe(403);
    const { items } = (await call("GET", "/api/studio/inbox", undefined, guest.token)).body;
    expect(items[0]).toMatchObject({ sealed: true, email: "s•••@test.dev" });
    expect((await call("POST", `/api/studio/inbox/${items[0].id}`, { done: true }, guest.token)).status).toBe(403);
  });

  it("takes a match from an idea to a ball on every fan's screen", async () => {
    const id = await make(admin, { startsAt: "2030-01-05T14:00:00Z" });
    const listed = (await call("GET", "/api/matches")).body.matches;
    expect(listed[0].id).toBe("demo"); // the contract's match always comes first
    expect(listed.find((m: any) => m.id === id)).toMatchObject({
      status: "scheduled",
      title: "Sunday final",
      venue: "Gachibowli",
      home: { short: "HYM" },
      away: { short: "MUM" },
    });
    const before = await call("GET", `/api/matches/${id}`);
    expect(before.body.innings).toEqual([]);
    expect(before.body.squads.hyd).toHaveLength(11);

    const watcher = new Fan(`${s.ws}?matchId=${id}&since=0`);
    await watcher.live();
    expect((await begin(id)).status).toBe(200);
    await watcher.until((f) => f.events.some((e) => e.type === "match"));
    const t = Date.now();
    expect((await press(id, { kind: "ball", ball: { bat: 4 } })).body.desk.score.runs).toBe(4);
    await watcher.until((f) => f.seqs.length === 1);
    expect(Date.now() - t).toBeLessThan(1000);

    await press(id, { kind: "undo" });
    await watcher.until((f) => f.events.some((e) => e.type === "undo"));
    expect(watcher.events.find((e) => e.type === "undo")).toMatchObject({ seq: 2, undoes: 1, score: { runs: 0 } });
    watcher.close();
    // Someone who was away gets the ball and its correction, in order.
    const late = (await call("GET", `/api/matches/${id}/balls?since=0`)).body.balls;
    expect(late.map((b: any) => [b.seq, b.type])).toEqual([
      [1, "ball"],
      [2, "undo"],
    ]);
    const now = (await call("GET", `/api/matches/${id}`)).body;
    expect(now.balls).toEqual([]);
    expect(now.match).toMatchObject({
      status: "live",
      score: { runs: 0, legalBalls: 0 },
      toss: { winner: "mum", choice: "bowl" },
    });
  });

  it("lets only a match's own people score it", async () => {
    const id = await make();
    const helper = await person();
    expect((await begin(id, other)).status).toBe(403);
    expect((await call("PATCH", `/api/studio/matches/${id}`, { title: "Mine now" }, other)).status).toBe(403);
    expect((await call("POST", `/api/studio/matches/${id}/scorers`, { email: "nobody@test.dev" }, admin)).status).toBe(
      404,
    );
    expect(
      (await call("POST", `/api/studio/matches/${id}/scorers`, { email: helper.email }, admin)).body.scorers,
    ).toHaveLength(1);
    expect((await begin(id, helper.token)).status).toBe(200);
    // A scorer sees that match and nothing else.
    expect(
      (await call("GET", "/api/studio/matches", undefined, helper.token)).body.matches.map((m: any) => m.id),
    ).toEqual([id]);
    expect((await call("GET", "/api/studio/people", undefined, helper.token)).status).toBe(403);
    expect((await call("PATCH", `/api/studio/matches/${id}`, { title: "Mine now" }, helper.token)).status).toBe(403);
    await call("DELETE", `/api/studio/matches/${id}/scorers/${helper.id}`, undefined, admin);
    expect((await press(id, { kind: "ball", ball: {} }, helper.token)).status).toBe(404);
    expect((await press(id, { kind: "ball", ball: {} }, owner)).status).toBe(200);
  });

  it("corrects the details of a match, with a fair share of the overs for each bowler", async () => {
    const id = await make(admin, { overs: 5 });
    expect((await desk(id)).bowlerLimit).toBe(1);
    const startsAt = "2027-01-10T04:30:00.000Z";
    const fixed = { title: "Sunday final, replayed", venue: "Uppal", startsAt, overs: 20 };
    expect((await call("PATCH", `/api/studio/matches/${id}`, fixed, admin)).status).toBe(200);
    expect(await desk(id)).toMatchObject({ title: fixed.title, venue: "Uppal", overs: 20, bowlerLimit: 4 });
    expect((await call("GET", `/api/matches/${id}`)).body.match).toMatchObject(fixed);
    await begin(id);
    expect((await call("PATCH", `/api/studio/matches/${id}`, { overs: 10 }, admin)).status).toBe(409);
    expect((await call("PATCH", `/api/studio/matches/${id}`, { title: "Final" }, admin)).status).toBe(200);
    expect((await desk(id)).title).toBe("Final");
  });

  it("counts a repeated press once, and refuses one made on an old desk", async () => {
    const id = await make();
    await begin(id);
    const a = { id: randomUUID(), after: 0, kind: "ball", ball: { bat: 2 } };
    const send = (x: object) => call("POST", `/api/studio/matches/${id}/score`, { actions: [x] }, admin);
    expect((await send(a)).body.done).toEqual([a.id]);
    expect((await send(a)).body.desk.score.runs).toBe(2);
    const stale = await send({ ...a, id: randomUUID() });
    expect(stale.status).toBe(409);
    expect(stale.body).toMatchObject({ code: "stale", done: [], desk: { seq: 1, score: { runs: 2 } } });
  });

  it("takes a queue from a desk that was offline, and stops at the first ball that isn't allowed", async () => {
    const id = await make();
    await begin(id);
    const list = [{ bat: 1 }, { bat: 6 }, { bat: 9 }, { bat: 1 }].map((ball, i) => ({
      id: randomUUID(),
      after: i,
      kind: "ball",
      ball,
    }));
    expect((await call("POST", `/api/studio/matches/${id}/score`, { actions: list }, admin)).status).toBe(400); // 9 is nonsense, so nothing is tried
    expect((await desk(id)).seq).toBe(0);
    list[2]!.ball = { bat: 2, extra: "bye", extras: 1 } as any; // well formed, but not cricket
    const r = await call("POST", `/api/studio/matches/${id}/score`, { actions: list }, admin);
    expect(r.status).toBe(400);
    expect(r.body).toMatchObject({ done: [list[0]!.id, list[1]!.id], desk: { seq: 2, score: { runs: 7 } } });
  });

  it("fixes the sides once play starts", async () => {
    const id = await make();
    const players = ["hyd-3", "hyd-1", "hyd-2", "hyd-8", "hyd-9", "hyd-10"];
    const r = await call(
      "PUT",
      `/api/studio/matches/${id}/lineup`,
      { team: "hyd", players, captain: "hyd-1", keeper: "hyd-3" },
      admin,
    );
    expect(r.body.desk.squads.hyd.map((p: any) => p.id)).toEqual(players);
    expect((await call("GET", `/api/matches/${id}`)).body.squads.hyd[1]).toMatchObject({
      id: "hyd-1",
      captain: true,
      keeper: false,
    });
    expect(
      (await call("PUT", `/api/studio/matches/${id}/lineup`, { team: "hyd", players: ["hyd-1", "mum-1"] }, admin))
        .status,
    ).toBe(400);
    await begin(id);
    expect((await call("PUT", `/api/studio/matches/${id}/lineup`, { team: "hyd", players }, admin)).status).toBe(409);
    expect((await call("POST", `/api/matches/${id}/ask`, { question: "Who is the captain?" })).body.answer).toBe(
      "Aarav Tellapur captains Hyderabad Meteors.",
    );
  });

  it("practice matches stay private, and only they can be bowled by the simulator", async () => {
    const real = await make();
    const id = await make(admin, { practice: true, title: undefined });
    expect((await call("GET", "/api/matches")).body.matches.some((m: any) => m.id === id)).toBe(false);
    expect(
      (await call("GET", "/api/studio/matches", undefined, other)).body.matches.some((m: any) => m.id === id),
    ).toBe(false);
    await begin(id);
    await begin(real);
    expect((await call("POST", `/api/studio/matches/${id}/bowl`, { balls: 6 }, admin)).body.desk.seq).toBeGreaterThan(
      0,
    );
    expect((await call("POST", `/api/studio/matches/${real}/bowl`, { balls: 1 }, admin)).status).toBe(409);
    expect((await call("POST", `/api/matches/${real}/simulate`, {}, admin)).status).toBe(409);
  });

  it("rewords a ball, and fans see the new words", async () => {
    const id = await make();
    await begin(id);
    const watcher = new Fan(`${s.ws}?matchId=${id}&since=0`);
    await watcher.live();
    await press(id, { kind: "ball", ball: { bat: 4 } });
    expect(
      (
        await call(
          "PATCH",
          `/api/studio/matches/${id}/balls/1`,
          { commentary: "Threaded through the covers!", angle: 90, distance: 65, length: "full" },
          admin,
        )
      ).status,
    ).toBe(200);
    await watcher.until((f) => f.events.some((e) => e.type === "edit"));
    expect(watcher.events.find((e) => e.type === "edit").ball).toMatchObject({
      seq: 1,
      commentary: "Threaded through the covers!",
      commentarySource: "scorer",
      shot: { angle: 90, distance: 65 },
    });
    expect(
      (await call("PATCH", `/api/studio/matches/${id}/balls/1`, { commentary: "you are an idiot" }, admin)).status,
    ).toBe(400);
    expect((await call("PATCH", `/api/studio/matches/${id}/balls/99`, { angle: 1 }, admin)).status).toBe(404);
    watcher.close();
  });

  it("exports a match that is safe to open in a spreadsheet", async () => {
    const id = await make();
    await begin(id);
    await press(id, { kind: "ball", ball: { bat: 1, commentary: '=HYPERLINK("x")' } });
    const res = await fetch(`${s.url}/api/studio/matches/${id}/export?format=csv`, {
      headers: { authorization: `Bearer ${admin}` },
    });
    const lines = (await res.text()).split("\r\n");
    expect(res.headers.get("content-type")).toContain("text/csv");
    expect(lines).toHaveLength(2);
    expect(lines[1]).toContain(`"'=HYPERLINK(""x"")"`);
  });

  it("builds a team from a pasted list, and never loses a player who has played", async () => {
    const players = parseRoster(
      "1. Rohan Das (wk)\n2) Imran Ali, bowler, spin\n\n- Teja Rao\nTeja Rao\nManoj K, all-rounder",
    );
    expect(players).toEqual([
      { name: "Rohan Das", role: "wk", style: null },
      { name: "Imran Ali", role: "bowl", style: "spin" },
      { name: "Teja Rao", role: "bat", style: null },
      { name: "Manoj K", role: "ar", style: "pace" },
    ]);
    const { id: team } = (
      await call(
        "POST",
        "/api/studio/teams",
        { name: "Gachibowli Gladiators", short: "ggl", colour: "#22AA66", players },
        admin,
      )
    ).body;
    const mine = (await call("GET", "/api/studio/teams", undefined, admin)).body.teams.find((t: any) => t.id === team);
    expect(mine).toMatchObject({ short: "GGL", editable: true, builtIn: false });
    expect(mine.players.map((p: any) => p.name)).toEqual(["Rohan Das", "Imran Ali", "Teja Rao", "Manoj K"]);
    expect((await call("POST", `/api/studio/teams/${team}/players`, { players: [{ name: "X" }] }, other)).status).toBe(
      403,
    );
    expect((await call("PATCH", "/api/studio/players/hyd-1", { name: "Hacked" }, admin)).status).toBe(403); // the demo's own players
    const id = await make(admin, { home: team, overs: 8 });
    expect((await desk(id)).bowlerLimit).toBe(2); // four players must be able to bowl eight overs
    expect((await call("DELETE", `/api/studio/players/${mine.players[2].id}`, undefined, admin)).status).toBe(200);
    expect((await desk(id)).squads[team]!.map((p) => p.name)).toEqual(["Rohan Das", "Imran Ali", "Manoj K"]);
    expect(
      (await call("POST", "/api/studio/teams", { name: "you are an idiot", short: "BAD", colour: "#22aa66" }, admin))
        .status,
    ).toBe(400);
  });

  it("shows addresses and roles to the owner only", async () => {
    const p = await person();
    const seen = (await call("GET", "/api/studio/people?search=fan", undefined, admin)).body.people;
    expect(seen.every((x: any) => /^.•••@/.test(x.email))).toBe(true);
    expect((await call("GET", `/api/studio/people?search=${p.email}`, undefined, admin)).body.total).toBe(0);
    expect((await call("GET", `/api/studio/people?search=${p.email}`, undefined, owner)).body.people[0].email).toBe(
      p.email,
    );
    expect((await call("POST", `/api/studio/people/${p.id}/role`, { role: "admin" }, admin)).status).toBe(403);
    expect((await call("POST", `/api/studio/people/${p.id}/role`, { role: "admin" }, owner)).status).toBe(200);
    expect((await call("GET", "/api/studio/people", undefined, p.token)).status).toBe(200); // works at once, with the old token
    await call("POST", `/api/studio/people/${p.id}/role`, { role: "fan" }, owner);
    expect((await call("GET", "/api/studio/people", undefined, p.token)).status).toBe(403);
  });

  it("moderates chat: hide, mute, and a record of what was blocked", async () => {
    const p = await person();
    const watcher = new Fan(`${s.ws}?matchId=demo&since=5`);
    await watcher.live();
    const { message } = (await call("POST", "/api/matches/demo/chat", { text: "buy my course" }, p.token)).body;
    expect((await call("POST", `/api/studio/chat/${message.id}/hide`, {}, admin)).status).toBe(200);
    await watcher.until((f) => f.events.some((e) => e.type === "chat-hidden" && e.id === message.id));
    expect((await call("GET", "/api/matches/demo/chat")).body.messages.some((m: any) => m.id === message.id)).toBe(
      false,
    );
    expect((await call("POST", `/api/studio/people/${p.id}/mute`, { minutes: 10 }, admin)).status).toBe(200);
    expect((await call("POST", "/api/matches/demo/chat", { text: "hello" }, p.token)).body.code).toBe("muted");
    expect((await call("POST", `/api/studio/people/${p.id}/mute`, { minutes: 600 }, admin)).status).toBe(400); // an admin's limit is an hour
    await call("POST", `/api/studio/people/${p.id}/mute`, { minutes: 0 }, admin);
    expect((await call("POST", "/api/matches/demo/chat", { text: "you are an idiot" }, p.token)).status).toBe(422);
    expect((await call("GET", "/api/studio/chat", undefined, admin)).body.blocked[0]).toMatchObject({
      text: "you are an idiot",
      caughtBy: "rules",
    });
    watcher.close();
  });

  it("shows where data is kept, and never a secret", async () => {
    const all = (await call("GET", "/api/studio/data", undefined, admin)).body;
    expect(all.tables.find((t: any) => t.name === "balls")).toMatchObject({
      rows: expect.any(Number),
      keep: expect.stringContaining("until deleted"),
    });
    for (const t of all.tables) {
      const { status, body } = await call("GET", `/api/studio/data/${t.name}`, undefined, admin);
      expect(status, t.name).toBe(200);
      expect(JSON.stringify(body), t.name).not.toMatch(/scrypt\$|person\d+@|p256dh|https:\/\//);
    }
    expect((await call("GET", "/api/studio/data/config", undefined, owner)).status).toBe(404);
  });

  it("a password change logs other devices out, and a reset link works once", async () => {
    const p = await person();
    const changed = await call("POST", "/api/me/password", { current: PASS, password: "brand-new-1" }, p.token);
    expect(changed.status).toBe(200);
    expect((await call("GET", "/api/me", undefined, p.token)).status).toBe(401);
    expect((await call("GET", "/api/me", undefined, changed.body.token)).status).toBe(200);
    const { path } = (await call("POST", `/api/studio/people/${p.id}/reset-link`, {}, owner)).body;
    const token = path.split("#")[1];
    expect((await call("GET", "/api/me", undefined, token)).status).toBe(401); // a link is not a login
    expect((await call("POST", "/api/auth/reset", { token, password: "third-pass-1" })).status).toBe(200);
    expect((await call("POST", "/api/auth/reset", { token, password: "fourth-pass-1" })).status).toBe(400);
    expect((await call("POST", `/api/studio/people/${p.id}/reset-link`, {}, admin)).status).toBe(403);
  });

  it("lets a fan delete their account, but not a shared test login", async () => {
    const p = await person();
    const shared = await person();
    await db.query("update krikbuzz.users set shared = true where id = $1", [shared.id]);
    expect((await call("DELETE", "/api/me", { password: PASS }, shared.token)).status).toBe(403);
    expect(
      (await call("POST", "/api/me/password", { current: PASS, password: "hijacked-1" }, shared.token)).status,
    ).toBe(403);
    expect((await call("DELETE", "/api/me", { password: "wrong" }, p.token)).status).toBe(400);
    await call("POST", "/api/site/support", { name: "P", email: p.email, message: "Please forget this too." });
    await call("PUT", "/api/site/email-choices", { product: true }, p.token);
    expect((await call("DELETE", "/api/me", { password: PASS }, p.token)).body).toEqual({ deleted: true });
    expect((await call("GET", "/api/me", undefined, p.token)).status).toBe(401);
    expect((await call("POST", "/api/auth/login", { email: p.email, password: PASS })).status).toBe(401);
    expect(
      await db.query(
        "select 1 from krikbuzz.requests where email = $1 union all select 1 from krikbuzz.email_choices where email = $1",
        [p.email],
      ),
    ).toEqual([]);
  });

  describe("deleting for good", () => {
    const side = async (token: string, name: string, short: string) =>
      (
        await call(
          "POST",
          "/api/studio/teams",
          { name, short, colour: "#3ddc97", players: ["One", "Two", "Three"].map((x) => ({ name: `${x} ${short}` })) },
          token,
        )
      ).body.id as string;
    /** A match between two new teams, with a ball bowled in it. */
    const played = async (token: string, name: string) => {
      const [home, away] = [await side(token, `${name} A`, "AAA"), await side(token, `${name} B`, "BBB")];
      const id = await make(token, { title: `${name} final`, home, away, overs: 2 });
      const { squads } = await desk(id, token);
      await press(id, { kind: "toss", winner: home, choice: "bat" }, token);
      const [bat, field] = [squads[home]!, squads[away]!];
      await press(id, { kind: "start", striker: bat[0]!.id, nonStriker: bat[1]!.id, bowler: field[2]!.id }, token);
      expect((await press(id, { kind: "ball", ball: { bat: 4 } }, token)).status).toBe(200);
      return { id, home, away };
    };
    const teams = async (token: string) =>
      (await call("GET", "/api/studio/teams", undefined, token)).body.teams as any[];
    const left = async (id: string) =>
      (
        await db.query(
          `select (select count(*) from krikbuzz.matches where id = $1)::int as matches, (select count(*) from krikbuzz.balls where match_id = $1)::int as balls,
            (select count(*) from krikbuzz.innings where match_id = $1)::int as innings, (select count(*) from krikbuzz.audit where match_id = $1)::int as audit`,
          [id],
        )
      )[0];

    it("takes a team off the list, and keeps its name where a scorecard needs it", async () => {
      const [me, stranger] = [await person(), await person()];
      const spare = await side(me.token, "Made by mistake", "OOP");
      expect((await call("DELETE", `/api/studio/teams/${spare}`, undefined, stranger.token)).status).toBe(403);
      expect((await call("DELETE", `/api/studio/teams/${spare}`, undefined, me.token)).body).toEqual({ deleted: true });
      expect(await db.query("select 1 from krikbuzz.players where team_id = $1", [spare])).toEqual([]);
      expect((await call("DELETE", `/api/studio/teams/${spare}`, undefined, me.token)).status).toBe(404);
      expect((await call("DELETE", "/api/studio/teams/hyd", undefined, owner)).status).toBe(409);

      const m = await played(me.token, "Lane");
      const busy = await call("DELETE", `/api/studio/teams/${m.home}`, undefined, me.token);
      expect([busy.status, busy.body.error]).toEqual([
        409,
        "Lane A is in Lane final, which isn't over. Archive that match first.",
      ]);
      await press(m.id, { kind: "abandon", reason: "Rain" }, me.token);
      expect((await call("DELETE", `/api/studio/teams/${m.home}`, undefined, me.token)).status).toBe(200);
      expect((await teams(me.token)).map((t) => t.name)).not.toContain("Lane A");
      expect((await call("GET", `/api/matches/${m.id}`)).body.match.home.name).toBe("Lane A");
      const again = { title: "Again", home: m.home, away: m.away, overs: 2 };
      expect((await call("POST", "/api/studio/matches", again, me.token)).status).toBe(400);
    });

    it("deletes a match with everything in it, once it is archived", async () => {
      const [me, stranger] = [await person(), await person()];
      const m = await played(me.token, "Park");
      const gone = (token: string) => call("DELETE", `/api/studio/matches/${m.id}`, undefined, token);
      expect((await gone(me.token)).status).toBe(404); // not archived yet
      await press(m.id, { kind: "abandon", reason: "Rain" }, me.token);
      await call("PATCH", `/api/studio/matches/${m.id}`, { archived: true }, me.token);
      expect((await gone(stranger.token)).status).toBe(404);
      await call("DELETE", `/api/studio/teams/${m.home}`, undefined, me.token);
      expect((await db.query("select retired from krikbuzz.teams where id = $1", [m.home]))[0]).toEqual({
        retired: true,
      });

      expect((await gone(me.token)).body).toEqual({ deleted: true });
      expect(await left(m.id)).toEqual({ matches: 0, balls: 0, innings: 0, audit: 0 });
      // The team that was only kept for this scorecard has gone with it. The stranger one is still in use.
      expect(
        (await db.query("select id from krikbuzz.teams where id = any ($1)", [[m.home, m.away]])).map((t) => t.id),
      ).toEqual([m.away]);
      const { activity } = (await call("GET", "/api/studio/activity", undefined, me.token)).body;
      expect(activity[0]).toMatchObject({ action: "delete", detail: "Deleted Park final for good" });
      expect((await call("DELETE", "/api/studio/matches/demo", undefined, owner)).status).toBe(404);
    });

    it("takes private matches and teams along with an account, and never makes a team part of the demo", async () => {
      const me = await person();
      const [mine, open] = [await played(me.token, "Private"), await played(me.token, "Public")];
      await call("POST", `/api/studio/matches/${open.id}/listing`, { listed: true }, owner);
      const watching = new Fan(`${s.ws}?matchId=${mine.id}`);
      const closed = new Promise<number>((done) => watching.ws.on("close", done));
      await expect.poll(() => watching.events.some((e) => e.type === "live")).toBe(true);
      expect((await call("DELETE", "/api/me", { password: PASS }, me.token)).status).toBe(200);
      expect(await closed).toBe(4404); // whoever was watching is told, not left with a frozen score

      expect(await left(mine.id)).toMatchObject({ matches: 0, balls: 0 });
      expect((await call("GET", `/api/matches/${mine.id}`)).status).toBe(404);
      const { match } = (await call("GET", `/api/matches/${open.id}`)).body;
      expect([match.home.name, match.away.name]).toEqual(["Public A", "Public B"]);

      const stranger = await person();
      const demo = ["Chennai Cyclones", "Hyderabad Meteors", "Kolkata Comets", "Mumbai Monsoon"];
      expect((await teams(stranger.token)).map((t) => t.name).sort()).toEqual(demo);
      const { table } = (await call("GET", "/api/site/league")).body;
      expect(table.map((r: any) => r.team.name).sort()).toEqual(demo);
    });
  });

  it("writes down who did what", async () => {
    const id = await make();
    await begin(id);
    const { activity } = (await call("GET", `/api/studio/activity?match=${id}`, undefined, admin)).body;
    expect(activity.map((a: any) => a.action)).toEqual(["start", "toss", "create"]);
    expect(activity[1]).toMatchObject({
      who: "admin 2",
      detail: "Mumbai Monsoon won the toss and chose to bowl",
      match: "Sunday final",
    });
  });

  it("counts cheers from the whole crowd", async () => {
    const a = new Fan(`${s.ws}?matchId=demo&since=5`);
    const b = new Fan(`${s.ws}?matchId=demo&since=5`);
    await Promise.all([a.live(), b.live()]);
    for (let i = 0; i < 20; i++) a.ws.send('{"type":"cheer"}');
    b.ws.send('{"type":"cheer"}');
    await b.until((f) => f.events.some((e) => e.type === "cheer"), 3000);
    expect(b.events.filter((e) => e.type === "cheer").reduce((sum, e) => sum + e.n, 0)).toBeLessThanOrEqual(5); // four from one fan at most, one from the other
    a.close();
    b.close();
  });
});
