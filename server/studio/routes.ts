import { Router, type Request, type RequestHandler } from "express";
import type { User } from "../../shared/types.ts";
import type { Deps } from "../app.ts";
import { HttpError } from "../core/errors.ts";
import { bearer, body, param, query } from "../core/http.ts";
import { Insight } from "./insight.ts";
import { StudioMatches } from "./matches.ts";
import { People } from "./people.ts";
import { Teams } from "./teams.ts";

/** Everything behind /studio. Each route says who it is for: a scorer, an admin or the owner. */
export function studioRoutes({ db, auth, bus, limit }: Deps) {
  const matches = new StudioMatches(db, limit);
  const teams = new Teams(db, limit);
  const people = new People(db, bus, auth);
  const insight = new Insight(db, matches);
  const r = Router();

  type Handler = (user: User, req: Request) => Promise<unknown>;
  const scorer =
    (run: Handler): RequestHandler =>
    async (req, res) => {
      const user = await auth.require(bearer(req));
      if (!user.studio) throw new HttpError(403, "Studio is for scorers and admins.");
      res.json(await run(user, req));
    };
  const anyone =
    (run: Handler): RequestHandler =>
    async (req, res) =>
      void res.json(await run(await auth.require(bearer(req)), req));
  const admin =
    (run: Handler): RequestHandler =>
    async (req, res) =>
      void res.json(await run(await auth.require(bearer(req), "admin"), req));
  const owner =
    (run: Handler): RequestHandler =>
    async (req, res) =>
      void res.json(await run(await auth.require(bearer(req), "owner"), req));
  const number = (v: string | undefined, or: number) =>
    Number.isSafeInteger(Number(v)) && Number(v) >= 0 && v ? Number(v) : or;

  r.get(
    "/overview",
    scorer((u) => insight.overview(u)),
  );
  r.get(
    "/activity",
    scorer(async (u, req) => ({
      activity: await insight.activity(
        u,
        number(query(req, "before"), Number.MAX_SAFE_INTEGER),
        query(req, "match") ?? null,
      ),
    })),
  );

  r.get(
    "/matches",
    scorer(async (u, req) => ({ matches: await matches.list(u, { archived: query(req, "archived") === "1" }) })),
  );
  // Any account may start a practice match, and then has a desk of its own. Real matches need an admin.
  r.post(
    "/matches",
    anyone((u, req) => matches.create(u, body(req))),
  );
  r.post(
    "/practice",
    async (req, res) => void res.status(201).json(await matches.practice(await auth.require(bearer(req)), body(req))),
  );
  r.get(
    "/matches/:id",
    scorer((u, req) => matches.desk(u, param(req))),
  );
  r.patch(
    "/matches/:id",
    scorer((u, req) => matches.edit(u, param(req), body(req))),
  );
  r.post(
    "/matches/:id/restore",
    scorer((u, req) => matches.restore(u, param(req))),
  );
  r.put(
    "/matches/:id/lineup",
    scorer((u, req) => matches.lineup(u, param(req), body(req))),
  );
  r.post(
    "/matches/:id/bowl",
    scorer((u, req) => matches.bowl(u, param(req), body(req))),
  );
  r.patch(
    "/matches/:id/balls/:seq",
    scorer((u, req) => matches.editBall(u, param(req), Number(param(req, "seq")), body(req))),
  );
  r.post(
    "/matches/:id/scorers",
    scorer((u, req) => matches.addScorer(u, param(req), body(req))),
  );
  r.delete(
    "/matches/:id/scorers/:user",
    scorer((u, req) => matches.removeScorer(u, param(req), param(req, "user"))),
  );
  r.post("/matches/:id/score", async (req, res) => {
    const { status, reply } = await matches.score(await auth.require(bearer(req)), param(req), body(req));
    res.status(status).json(reply);
  });
  r.get("/matches/:id/export", async (req, res) => {
    const format = query(req, "format") === "json" ? "json" : "csv";
    const text = await matches.export(await auth.require(bearer(req)), param(req), format);
    res
      .type(format === "json" ? "application/json" : "text/csv; charset=utf-8")
      .attachment(`${param(req)}.${format}`)
      .send(text);
  });

  r.get(
    "/teams",
    scorer(async (u) => ({ teams: await teams.list(u) })),
  );
  r.post(
    "/teams",
    admin((u, req) => teams.create(u, body(req))),
  );
  r.patch(
    "/teams/:id",
    admin((u, req) => teams.edit(u, param(req), body(req))),
  );
  r.put(
    "/teams/:id/order",
    admin((u, req) => teams.order(u, param(req), body(req))),
  );
  r.post(
    "/teams/:id/players",
    admin((u, req) => teams.addPlayers(u, param(req), body(req))),
  );
  r.patch(
    "/players/:id",
    admin((u, req) => teams.editPlayer(u, param(req), body(req))),
  );
  r.delete(
    "/players/:id",
    admin((u, req) => teams.retirePlayer(u, param(req))),
  );

  r.get(
    "/people",
    admin((u, req) => people.list(u, query(req, "search") ?? "", number(query(req, "page"), 0))),
  );
  r.post(
    "/people/:id/mute",
    admin((u, req) => people.mute(u, param(req), body(req).minutes)),
  );
  r.post(
    "/people/:id/role",
    owner((u, req) => people.setRole(u, param(req), body(req).role)),
  );
  r.post(
    "/people/:id/reset-link",
    owner((u, req) => people.resetLink(u, param(req))),
  );
  r.get(
    "/chat",
    admin((_, req) => people.chat(query(req, "match") ?? null)),
  );
  r.post(
    "/chat/:id/hide",
    admin((u, req) => people.hide(u, Number(param(req)), body(req).hidden !== false)),
  );

  r.get(
    "/data",
    admin(() => insight.data()),
  );
  r.get(
    "/data/:table",
    admin((u, req) => insight.rows(u, param(req, "table"))),
  );
  r.get(
    "/health",
    admin(() => insight.health()),
  );
  return r;
}
