import { Router, type Request, type RequestHandler } from "express";
import type { User } from "../../shared/types.ts";
import type { Deps } from "../app.ts";
import { bearer, body, param, query } from "../core/http.ts";
import { Insight } from "./insight.ts";
import { StudioMatches } from "./matches.ts";
import { People } from "./people.ts";
import { Teams } from "./teams.ts";

/** Everything behind /studio. Each route says who it is for: anyone with an account, an admin or the owner. */
export function studioRoutes({ db, auth, bus, limit }: Deps) {
  const matches = new StudioMatches(db, limit);
  const teams = new Teams(db, limit);
  const people = new People(db, bus, auth);
  const insight = new Insight(db, matches);
  const r = Router();

  type Handler = (user: User, req: Request) => Promise<unknown>;
  /** A fan is only ever shown their own matches and teams, and the matches they were asked to score. */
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
    anyone((u) => insight.overview(u)),
  );
  r.get(
    "/activity",
    anyone(async (u, req) => ({
      activity: await insight.activity(
        u,
        number(query(req, "before"), Number.MAX_SAFE_INTEGER),
        query(req, "match") ?? null,
      ),
    })),
  );

  r.get(
    "/matches",
    anyone(async (u, req) => ({ matches: await matches.list(u, { archived: query(req, "archived") === "1" }) })),
  );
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
    anyone((u, req) => matches.desk(u, param(req))),
  );
  r.patch(
    "/matches/:id",
    anyone((u, req) => matches.edit(u, param(req), body(req))),
  );
  r.post(
    "/matches/:id/listing",
    anyone((u, req) => matches.setListing(u, param(req), body(req).listed)),
  );
  r.post(
    "/matches/:id/restore",
    anyone((u, req) => matches.restore(u, param(req))),
  );
  r.delete(
    "/matches/:id",
    anyone((u, req) => matches.erase(u, param(req))),
  );
  r.put(
    "/matches/:id/lineup",
    anyone((u, req) => matches.lineup(u, param(req), body(req))),
  );
  r.post(
    "/matches/:id/bowl",
    anyone((u, req) => matches.bowl(u, param(req), body(req))),
  );
  r.patch(
    "/matches/:id/balls/:seq",
    anyone((u, req) => matches.editBall(u, param(req), Number(param(req, "seq")), body(req))),
  );
  r.post(
    "/matches/:id/scorers",
    anyone((u, req) => matches.addScorer(u, param(req), body(req))),
  );
  r.delete(
    "/matches/:id/scorers/:user",
    anyone((u, req) => matches.removeScorer(u, param(req), param(req, "user"))),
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
    anyone(async (u) => ({ teams: await teams.list(u) })),
  );
  r.post(
    "/teams",
    anyone((u, req) => teams.create(u, body(req))),
  );
  r.patch(
    "/teams/:id",
    anyone((u, req) => teams.edit(u, param(req), body(req))),
  );
  r.delete(
    "/teams/:id",
    anyone((u, req) => teams.remove(u, param(req))),
  );
  r.put(
    "/teams/:id/order",
    anyone((u, req) => teams.order(u, param(req), body(req))),
  );
  r.post(
    "/teams/:id/players",
    anyone((u, req) => teams.addPlayers(u, param(req), body(req))),
  );
  r.patch(
    "/players/:id",
    anyone((u, req) => teams.editPlayer(u, param(req), body(req))),
  );
  r.delete(
    "/players/:id",
    anyone((u, req) => teams.retirePlayer(u, param(req))),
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
    admin((u, req) => people.chat(u, query(req, "match") ?? null)),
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
    admin((u) => insight.health(u)),
  );
  return r;
}
