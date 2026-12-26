import { timingSafeEqual } from "node:crypto";
import { Hono } from "hono";
import { BUCKETS, type ChatMessage } from "../../shared/types.ts";
import { answer } from "../ai/ask.ts";
import { rejected } from "../ai/meter.ts";
import { caughtBy } from "../ai/moderation.ts";
import type { Deps } from "../app.ts";
import { HttpError } from "../core/errors.ts";
import { bearer, clientIp, param, readJson } from "../core/http.ts";

/** The endpoints every fan uses. Their paths and shapes are fixed by the required contract. */
export function fanRoutes({ db, matches, auth, bus, push, llm, limit }: Deps) {
  const app = new Hono();

  app.get("/matches", async (c) => c.json(await matches.list()));
  app.get("/matches/:id", async (c) => c.json(await matches.snapshot(param(c))));

  app.get("/matches/:id/balls", async (c) => {
    const since = Number(c.req.query("since") ?? 0);
    if (!Number.isInteger(since) || since < 0) throw new HttpError(400, "since must be a whole number, 0 or more.");
    return c.json({ balls: await matches.ballsAfter(param(c), await matches.replayFrom(param(c), since), 3000) });
  });

  app.post("/matches/:id/predictions", async (c) => {
    const user = await auth.require(bearer(c));
    const { innings, over, bucket } = await readJson(c);
    if (innings !== 1 && innings !== 2) throw new HttpError(400, "innings must be 1 or 2.");
    if (!Number.isInteger(over) || over < 0 || over > 1000) throw new HttpError(400, "over must be a whole number.");
    if (!BUCKETS.includes(bucket)) throw new HttpError(400, "bucket must be 0-5, 6-10 or 11+.");
    const [r] = await db.query("select krikbuzz.predict($1, $2, $3, $4, $5) as r", [param(c), user.id, innings, over, bucket]);
    switch (r!.r) {
      case "ok": return c.json({ prediction: { innings, over, bucket, status: "open", points: 0 } }, 201);
      case "locked": throw new HttpError(409, "That over has already started, so its predictions are locked.", { code: "locked" });
      case "duplicate": throw new HttpError(409, "You have already predicted that over.", { code: "duplicate" });
      case "no_match": throw new HttpError(404, "There is no match with that id.");
      default: throw new HttpError(400, "There is no such over in this match.");
    }
  });
  app.get("/matches/:id/predictions", async (c) =>
    c.json({ predictions: await matches.myPredictions(param(c), (await auth.require(bearer(c))).id) }));
  app.get("/matches/:id/leaderboard", async (c) => {
    const me = await auth.user(bearer(c));
    return c.json(await matches.leaderboard(param(c), c.req.query("scope") === "match" ? "match" : "all", me?.id));
  });

  app.get("/matches/:id/chat", async (c) => {
    await matches.row(param(c));
    const rows = await db.query<ChatMessage>(`select id, user_id as "userId", user_name as name, text, created_at as at
      from krikbuzz.chat where match_id = $1 and not hidden order by id desc limit 50`, [param(c)]);
    return c.json({ messages: rows.reverse() });
  });
  app.post("/matches/:id/chat", async (c) => {
    const user = await auth.require(bearer(c));
    const raw = (await readJson(c)).text;
    const text = typeof raw === "string" ? raw.replace(/\s+/g, " ").trim() : "";
    if (!text || text.length > 280) throw new HttpError(400, "Write a message of up to 280 characters.");
    if (user.mutedUntil && new Date(user.mutedUntil) > new Date()) throw new HttpError(403, "A moderator has muted you in chat for now.", { code: "muted", until: user.mutedUntil });
    await matches.row(param(c));
    await limit(`chat:${user.id}`, 5, 10_000, "That's 5 messages in 10 seconds. Wait a moment, then send again.");
    const caught = await caughtBy(text, llm);
    if (caught) {
      await db.query("insert into krikbuzz.chat_blocked (match_id, user_id, user_name, text, caught_by) values ($1, $2, $3, $4, $5)", [param(c), user.id, user.name, text, caught]);
      throw new HttpError(422, "That message looks abusive, so it wasn't sent. Reword it and try again.", { code: "abusive" });
    }
    const [message] = await db.query<ChatMessage>(`insert into krikbuzz.chat (match_id, user_id, user_name, text) values ($1, $2, $3, $4)
      returning id, user_id as "userId", user_name as name, text, created_at as at`, [param(c), user.id, user.name, text]);
    await bus.publish({ k: "chat", m: param(c), message });
    return c.json({ message }, 201);
  });

  app.post("/matches/:id/ask", async (c) => {
    const user = await auth.user(bearer(c));
    const raw = (await readJson(c)).question;
    const question = typeof raw === "string" ? raw.trim() : "";
    if (!question || question.length > 300) throw new HttpError(400, "Ask a question of up to 300 characters.");
    await limit(`ask:${user?.id ?? clientIp(c)}`, 12, 60_000, "That's a lot of questions. Wait a minute, then ask again.");
    const start = Date.now();
    const { rejected: threwAway, ...reply } = await answer(question, await matches.data(param(c)), llm);
    // Kept without a name, so Studio can show what fans ask and what the app had to refuse.
    await Promise.all([
      db.query("insert into krikbuzz.ask_log (match_id, question, answer, refused, source, ms) values ($1, $2, $3, $4, $5, $6)", [param(c), question, reply.answer, reply.refused, reply.source, Date.now() - start]),
      threwAway && rejected(db, "ask", 1),
    ]);
    return c.json(reply);
  });

  app.post("/matches/:id/simulate", async (c) => {
    const admin = await auth.require(bearer(c), "admin");
    await limit(`simulate:${admin.id}`, 30, 60_000, "That's a lot of extra balls. Wait a minute, then try again.");
    const text = await c.req.text();
    let n = 1;
    try { if (text) n = JSON.parse(text)?.balls ?? 1; } catch { throw new HttpError(400, "Send the request body as JSON."); }
    if (!Number.isInteger(n) || n < 1 || n > 12) throw new HttpError(400, "balls must be from 1 to 12.");
    if ((await matches.row(param(c))).mode !== "auto") throw new HttpError(409, "A person is scoring this match. Only the demo can be simulated.");
    const balls = [];
    for (let i = 0; i < n; i++) balls.push((await db.query("select krikbuzz.bowl($1) as b", [param(c)]))[0]!.b);
    return c.json({ bowled: balls.length, seq: balls.at(-1).seq });
  });

  app.get("/push/key", async (c) => c.json({ key: await push.publicKey() }));
  app.post("/matches/:id/push", async (c) => c.json(await push.subscribe(param(c), await readJson(c)), 201));
  app.delete("/matches/:id/push", async (c) => c.json(await push.unsubscribe(param(c), await readJson(c))));

  /** Called by the database, not by people, when a wicket falls. */
  app.post("/internal/wicket", async (c) => {
    const [row] = await db.query("select value from krikbuzz.config where key = 'hook_secret'");
    const given = Buffer.from(c.req.header("x-hook-secret") ?? "");
    const want = Buffer.from(row!.value);
    if (given.length !== want.length || !timingSafeEqual(given, want)) throw new HttpError(404, "There is nothing at this address.");
    const { matchId, seq } = await readJson(c);
    const [ball] = await matches.ballsAfter(String(matchId), Number(seq) - 1, 1);
    return c.json({ sent: ball?.isWicket ? await push.wicket(ball) : 0 });
  });

  return app;
}
