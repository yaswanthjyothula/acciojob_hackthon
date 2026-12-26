import { timingSafeEqual } from "node:crypto";
import { Hono, type Context } from "hono";
import { cors } from "hono/cors";
import { bodyLimit } from "hono/body-limit";
import { BUCKETS, type ChatMessage } from "../shared/types.ts";
import { answer, type MatchData } from "./ai/ask.ts";
import { rememberGatewayToken, type Llm } from "./ai/llm.ts";
import { isAbusive } from "./ai/moderation.ts";
import type { Auth } from "./core/auth.ts";
import type { Db } from "./core/db.ts";
import { HttpError } from "./core/errors.ts";
import type { Matches } from "./fan/matches.ts";
import type { Push } from "./fan/push.ts";
import type { Bus } from "./realtime/bus.ts";

export interface Deps { db: Db; matches: Matches; auth: Auth; bus: Bus; push: Push; llm: Llm }

export function createApp({ db, matches, auth, bus, push, llm }: Deps) {
  const app = new Hono().basePath("/api");
  const bearer = (c: Context) => c.req.header("authorization");
  const body = async (c: Context): Promise<any> => {
    try { return await c.req.json(); } catch { throw new HttpError(400, "Send the request body as JSON."); }
  };
  const limit = async (key: string, max: number, ms: number, message: string) => {
    const [r] = await db.query("select krikbuzz.allow($1, $2, $3) as wait", [key, max, ms]);
    if (r!.wait > 0) throw new HttpError(429, message, { retryAfterMs: r!.wait });
  };
  const id = (c: Context) => c.req.param("id")!;

  app.use("*", cors({ origin: "*", allowHeaders: ["authorization", "content-type"], exposeHeaders: ["retry-after"] }));
  app.use("*", bodyLimit({ maxSize: 16 * 1024, onError: (c) => c.json({ error: "That request is too large." }, 413) }));
  app.use("*", async (c, next) => {
    rememberGatewayToken(c.req.header("x-vercel-oidc-token"));
    await next();
    c.header("cache-control", "no-store");
    c.header("x-content-type-options", "nosniff");
  });
  app.onError((err, c) => {
    if (err instanceof HttpError) {
      if (err.extra.retryAfterMs) c.header("retry-after", String(Math.ceil(Number(err.extra.retryAfterMs) / 1000)));
      return c.json({ error: err.message, ...err.extra }, err.status as 400);
    }
    console.error(c.req.method, c.req.path, err);
    return c.json({ error: "Something went wrong on our side. Try again." }, 500);
  });
  app.notFound((c) => c.json({ error: "There is nothing at this address." }, 404));

  app.get("/health", (c) => c.json({ status: "ok" }));

  app.post("/auth/signup", async (c) => c.json(await auth.signup(await body(c)), 201));
  app.post("/auth/login", async (c) => c.json(await auth.login(await body(c))));
  app.get("/auth/me", async (c) => c.json({ user: await auth.require(bearer(c)) }));

  app.get("/matches", async (c) => c.json(await matches.list()));
  app.get("/matches/:id", async (c) => c.json(await matches.snapshot(id(c))));

  app.get("/matches/:id/balls", async (c) => {
    const since = Number(c.req.query("since") ?? 0);
    if (!Number.isInteger(since) || since < 0) throw new HttpError(400, "since must be a whole number, 0 or more.");
    const balls = await matches.ballsAfter(id(c), await matches.replayFrom(id(c), since), 3000);
    return c.json({ balls });
  });

  app.post("/matches/:id/predictions", async (c) => {
    const user = await auth.require(bearer(c));
    const { innings, over, bucket } = (await body(c)) ?? {};
    if (innings !== 1 && innings !== 2) throw new HttpError(400, "innings must be 1 or 2.");
    if (!Number.isInteger(over) || over < 0 || over > 1000) throw new HttpError(400, "over must be a whole number.");
    if (!BUCKETS.includes(bucket)) throw new HttpError(400, "bucket must be 0-5, 6-10 or 11+.");
    const [r] = await db.query("select krikbuzz.predict($1, $2, $3, $4, $5) as r", [id(c), user.id, innings, over, bucket]);
    switch (r!.r) {
      case "ok": return c.json({ prediction: { innings, over, bucket, status: "open", points: 0 } }, 201);
      case "locked": throw new HttpError(409, "That over has already started, so its predictions are locked.", { code: "locked" });
      case "duplicate": throw new HttpError(409, "You have already predicted that over.", { code: "duplicate" });
      case "no_match": throw new HttpError(404, "There is no match with that id.");
      default: throw new HttpError(400, "There is no such over in this match.");
    }
  });
  app.get("/matches/:id/predictions", async (c) =>
    c.json({ predictions: await matches.myPredictions(id(c), (await auth.require(bearer(c))).id) }));
  app.get("/matches/:id/leaderboard", async (c) => {
    const me = await auth.user(bearer(c));
    return c.json(await matches.leaderboard(id(c), c.req.query("scope") === "match" ? "match" : "all", me?.id));
  });

  app.get("/matches/:id/chat", async (c) => {
    await matches.row(id(c));
    const rows = await db.query<ChatMessage>(`select id, user_id as "userId", user_name as name, text, created_at as at
      from krikbuzz.chat where match_id = $1 order by id desc limit 50`, [id(c)]);
    return c.json({ messages: rows.reverse() });
  });
  app.post("/matches/:id/chat", async (c) => {
    const user = await auth.require(bearer(c));
    const raw = (await body(c))?.text;
    const text = typeof raw === "string" ? raw.replace(/\s+/g, " ").trim() : "";
    if (!text || text.length > 280) throw new HttpError(400, "Write a message of up to 280 characters.");
    await matches.row(id(c));
    await limit(`chat:${user.id}`, 5, 10_000, "That's 5 messages in 10 seconds. Wait a moment, then send again.");
    if (await isAbusive(text, llm)) throw new HttpError(422, "That message looks abusive, so it wasn't sent. Reword it and try again.", { code: "abusive" });
    const [message] = await db.query<ChatMessage>(`insert into krikbuzz.chat (match_id, user_id, user_name, text) values ($1, $2, $3, $4)
      returning id, user_id as "userId", user_name as name, text, created_at as at`, [id(c), user.id, user.name, text]);
    await bus.publish({ k: "chat", m: id(c), message });
    return c.json({ message }, 201);
  });

  app.post("/matches/:id/ask", async (c) => {
    const user = await auth.user(bearer(c));
    const raw = (await body(c))?.question;
    const question = typeof raw === "string" ? raw.trim() : "";
    if (!question || question.length > 300) throw new HttpError(400, "Ask a question of up to 300 characters.");
    const who = user?.id ?? c.req.header("x-real-ip") ?? c.req.header("x-forwarded-for")?.split(",")[0] ?? "local";
    await limit(`ask:${who}`, 12, 60_000, "That's a lot of questions. Wait a minute, then ask again.");
    const match = await matches.info(id(c));
    const [innings, balls, squads] = await Promise.all([
      matches.scorecard(id(c), match.fixture),
      matches.ballsAfter(id(c), (await matches.row(id(c))).fixture_start_seq - 1, 3000),
      db.query("select p.name, t.name as team from krikbuzz.players p join krikbuzz.teams t on t.id = p.team_id where p.team_id in ($1, $2)", [match.batting.id, match.bowling.id]),
    ]);
    return c.json(await answer(question, { match, innings, balls, squads } as MatchData, llm));
  });

  app.post("/matches/:id/simulate", async (c) => {
    const admin = await auth.require(bearer(c), "admin");
    await limit(`simulate:${admin.id}`, 30, 60_000, "That's a lot of extra balls. Wait a minute, then try again.");
    const text = await c.req.text();
    let n = 1;
    try { if (text) n = JSON.parse(text)?.balls ?? 1; } catch { throw new HttpError(400, "Send the request body as JSON."); }
    if (!Number.isInteger(n) || n < 1 || n > 12) throw new HttpError(400, "balls must be from 1 to 12.");
    await matches.row(id(c));
    const balls = [];
    for (let i = 0; i < n; i++) balls.push((await db.query("select krikbuzz.bowl($1) as b", [id(c)]))[0]!.b);
    return c.json({ bowled: balls.length, seq: balls.at(-1).seq });
  });

  app.get("/push/key", async (c) => c.json({ key: await push.publicKey() }));
  app.post("/matches/:id/push", async (c) => c.json(await push.subscribe(id(c), await body(c)), 201));
  app.delete("/matches/:id/push", async (c) => c.json(await push.unsubscribe(await body(c))));

  /** Called by the database, not by people, when a wicket falls. */
  app.post("/internal/wicket", async (c) => {
    const [row] = await db.query("select value from krikbuzz.config where key = 'hook_secret'");
    const given = Buffer.from(c.req.header("x-hook-secret") ?? "");
    const want = Buffer.from(row!.value);
    if (given.length !== want.length || !timingSafeEqual(given, want)) throw new HttpError(404, "There is nothing at this address.");
    const { matchId, seq } = await body(c);
    const [ball] = await matches.ballsAfter(String(matchId), Number(seq) - 1, 1);
    return c.json({ sent: ball?.isWicket ? await push.wicket(ball) : 0 });
  });

  return app;
}
