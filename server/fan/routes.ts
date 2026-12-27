import { Router } from "express";
import { BUCKETS, type ChatMessage } from "../../shared/types.ts";
import { answer } from "../ai/ask.ts";
import { rejected } from "../ai/meter.ts";
import { caughtBy } from "../ai/moderation.ts";
import type { Deps } from "../app.ts";
import { HttpError } from "../core/errors.ts";
import { bearer, body, clientIp, fromDatabase, param, query } from "../core/http.ts";

/** The endpoints every fan uses. Their paths and shapes are fixed by the required contract. */
export function fanRoutes({ db, matches, auth, bus, push, llm, limit }: Deps) {
  const r = Router();

  r.get("/matches", async (_, res) => void res.json(await matches.list()));
  r.get("/matches/:id", async (req, res) => void res.json(await matches.snapshot(param(req))));

  r.get(
    "/matches/:id/results/:fixture",
    async (req, res) => void res.json(await matches.past(param(req), Number(param(req, "fixture")))),
  );

  r.get("/matches/:id/balls", async (req, res) => {
    const since = Number(query(req, "since") ?? 0);
    if (!Number.isInteger(since) || since < 0) throw new HttpError(400, "since must be a whole number, 0 or more.");
    res.json({ balls: await matches.ballsAfter(param(req), await matches.replayFrom(param(req), since), 3000) });
  });

  r.post("/matches/:id/predictions", async (req, res) => {
    const user = await auth.require(bearer(req));
    const { innings, over, bucket } = body(req);
    if (innings !== 1 && innings !== 2) throw new HttpError(400, "innings must be 1 or 2.");
    if (!Number.isInteger(over) || over < 0 || over > 1000) throw new HttpError(400, "over must be a whole number.");
    if (!BUCKETS.includes(bucket)) throw new HttpError(400, "bucket must be 0-5, 6-10 or 11+.");
    const [row] = await db.query("select krikbuzz.predict($1, $2, $3, $4, $5) as r", [
      param(req),
      user.id,
      innings,
      over,
      bucket,
    ]);
    switch (row!.r) {
      case "ok":
        return void res.status(201).json({ prediction: { innings, over, bucket, status: "open", points: 0 } });
      case "locked":
        throw new HttpError(409, "That over has already started, so its predictions are locked.", { code: "locked" });
      case "duplicate":
        throw new HttpError(409, "You have already predicted that over.", { code: "duplicate" });
      case "no_match":
        throw new HttpError(404, "There is no match with that id.");
      default:
        throw new HttpError(400, "There is no such over in this match.");
    }
  });
  r.get(
    "/matches/:id/predictions",
    async (req, res) =>
      void res.json({ predictions: await matches.myPredictions(param(req), (await auth.require(bearer(req))).id) }),
  );
  r.get("/matches/:id/leaderboard", async (req, res) => {
    const me = await auth.user(bearer(req));
    res.json(await matches.leaderboard(param(req), query(req, "scope") === "match" ? "match" : "all", me?.id));
  });

  r.get("/matches/:id/chat", async (req, res) => {
    await matches.row(param(req));
    const rows = await db.query<ChatMessage>(
      `select id, user_id as "userId", user_name as name, text, created_at as at
      from krikbuzz.chat where match_id = $1 and not hidden order by id desc limit 50`,
      [param(req)],
    );
    res.json({ messages: rows.reverse() });
  });
  r.post("/matches/:id/chat", async (req, res) => {
    const user = await auth.require(bearer(req));
    const raw = body(req).text;
    const text = typeof raw === "string" ? raw.replace(/\s+/g, " ").trim() : "";
    if (!text || text.length > 280) throw new HttpError(400, "Write a message of up to 280 characters.");
    if (user.mutedUntil && new Date(user.mutedUntil) > new Date())
      throw new HttpError(403, "A moderator has muted you in chat for now.", { code: "muted", until: user.mutedUntil });
    await matches.row(param(req));
    await limit(`chat:${user.id}`, 5, 10_000, "That's 5 messages in 10 seconds. Wait a moment, then send again.");
    const caught = await caughtBy(text, llm);
    if (caught) {
      await db.query(
        "insert into krikbuzz.chat_blocked (match_id, user_id, user_name, text, caught_by) values ($1, $2, $3, $4, $5)",
        [param(req), user.id, user.name, text, caught],
      );
      throw new HttpError(422, "That message looks abusive, so it wasn't sent. Reword it and try again.", {
        code: "abusive",
      });
    }
    const [message] = await db.query<ChatMessage>(
      `insert into krikbuzz.chat (match_id, user_id, user_name, text) values ($1, $2, $3, $4)
      returning id, user_id as "userId", user_name as name, text, created_at as at`,
      [param(req), user.id, user.name, text],
    );
    await bus.publish({ k: "chat", m: param(req), message });
    res.status(201).json({ message });
  });

  r.post("/matches/:id/ask", async (req, res) => {
    const user = await auth.user(bearer(req));
    const raw = body(req).question;
    const question = typeof raw === "string" ? raw.trim() : "";
    if (!question || question.length > 300) throw new HttpError(400, "Ask a question of up to 300 characters.");
    await limit(
      `ask:${user?.id ?? clientIp(req)}`,
      12,
      60_000,
      "That's a lot of questions. Wait a minute, then ask again.",
    );
    const start = Date.now();
    const { rejected: threwAway, ...reply } = await answer(question, await matches.data(param(req)), llm);
    // Kept without a name, so Studio can show what fans ask and what the app had to refuse.
    await Promise.all([
      db.query(
        "insert into krikbuzz.ask_log (match_id, question, answer, refused, source, ms) values ($1, $2, $3, $4, $5, $6)",
        [param(req), question, reply.answer, reply.refused, reply.source, Date.now() - start],
      ),
      threwAway && rejected(db, "ask", 1),
    ]);
    res.json(reply);
  });

  r.post("/matches/:id/simulate", async (req, res) => {
    const admin = await auth.require(bearer(req), "admin");
    await limit(`simulate:${admin.id}`, 30, 60_000, "That's a lot of extra balls. Wait a minute, then try again.");
    const n = body(req).balls ?? 1; // an empty body means one ball
    if (!Number.isInteger(n) || n < 1 || n > 12) throw new HttpError(400, "balls must be from 1 to 12.");
    if ((await matches.row(param(req))).mode !== "auto")
      throw new HttpError(409, "A person is scoring this match. Only the demo can be simulated.");
    const balls = [];
    for (let i = 0; i < n; i++) balls.push((await db.query("select krikbuzz.bowl($1) as b", [param(req)]))[0]!.b);
    res.json({ bowled: balls.length, seq: balls.at(-1).seq });
  });

  r.get("/push/key", async (_, res) => void res.json({ key: await push.publicKey() }));
  r.post(
    "/matches/:id/push",
    async (req, res) => void res.status(201).json(await push.subscribe(param(req), body(req))),
  );
  r.delete("/matches/:id/push", async (req, res) => void res.json(await push.unsubscribe(param(req), body(req))));

  /** Called by the database, not by people, when a wicket falls. */
  r.post("/internal/wicket", async (req, res) => {
    await fromDatabase(db, req);
    const { matchId, seq } = body(req);
    const [ball] = await matches.ballsAfter(String(matchId), Number(seq) - 1, 1);
    res.json({ sent: ball?.isWicket ? await push.wicket(ball) : 0 });
  });

  return r;
}
