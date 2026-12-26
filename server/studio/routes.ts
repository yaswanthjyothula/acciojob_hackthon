import { Hono, type Context } from "hono";
import type { User } from "../../shared/types.ts";
import type { Deps } from "../app.ts";
import { HttpError } from "../core/errors.ts";
import { bearer, param, readJson } from "../core/http.ts";
import { Insight } from "./insight.ts";
import { StudioMatches } from "./matches.ts";
import { People } from "./people.ts";
import { Teams } from "./teams.ts";

/** Everything behind /studio. Each route says who it is for: a scorer, an admin or the owner. */
export function studioRoutes({ db, auth, bus, limit }: Deps) {
  const matches = new StudioMatches(db, limit), teams = new Teams(db, limit), people = new People(db, bus, auth), insight = new Insight(db, matches);
  const app = new Hono();

  type Handler = (user: User, c: Context) => Promise<unknown>;
  const scorer = (run: Handler) => async (c: Context) => {
    const user = await auth.require(bearer(c));
    if (!user.studio) throw new HttpError(403, "Studio is for scorers and admins.");
    return c.json((await run(user, c)) as object);
  };
  const admin = (run: Handler) => async (c: Context) => c.json((await run(await auth.require(bearer(c), "admin"), c)) as object);
  const owner = (run: Handler) => async (c: Context) => c.json((await run(await auth.require(bearer(c), "owner"), c)) as object);
  const number = (v: string | undefined, or: number) => (Number.isSafeInteger(Number(v)) && Number(v) >= 0 && v ? Number(v) : or);

  app.get("/overview", scorer((u) => insight.overview(u)));
  app.get("/activity", scorer(async (u, c) => ({ activity: await insight.activity(u, number(c.req.query("before"), Number.MAX_SAFE_INTEGER), c.req.query("match") ?? null) })));

  app.get("/matches", scorer(async (u, c) => ({ matches: await matches.list(u, { archived: c.req.query("archived") === "1" }) })));
  app.post("/matches", scorer(async (u, c) => matches.create(u, await readJson(c))));
  app.get("/matches/:id", scorer((u, c) => matches.desk(u, param(c))));
  app.patch("/matches/:id", scorer(async (u, c) => matches.edit(u, param(c), await readJson(c))));
  app.post("/matches/:id/restore", scorer((u, c) => matches.restore(u, param(c))));
  app.put("/matches/:id/lineup", scorer(async (u, c) => matches.lineup(u, param(c), await readJson(c))));
  app.post("/matches/:id/bowl", scorer(async (u, c) => matches.bowl(u, param(c), await readJson(c))));
  app.patch("/matches/:id/balls/:seq", scorer(async (u, c) => matches.editBall(u, param(c), Number(param(c, "seq")), await readJson(c))));
  app.post("/matches/:id/scorers", scorer(async (u, c) => matches.addScorer(u, param(c), await readJson(c))));
  app.delete("/matches/:id/scorers/:user", scorer((u, c) => matches.removeScorer(u, param(c), param(c, "user"))));
  app.post("/matches/:id/score", async (c) => {
    const { status, reply } = await matches.score(await auth.require(bearer(c)), param(c), await readJson(c));
    return c.json(reply, status as 200);
  });
  app.get("/matches/:id/export", async (c) => {
    const format = c.req.query("format") === "json" ? "json" : "csv";
    const text = await matches.export(await auth.require(bearer(c)), param(c), format);
    return c.body(text, 200, { "content-type": format === "json" ? "application/json" : "text/csv; charset=utf-8", "content-disposition": `attachment; filename="${param(c)}.${format}"` });
  });

  app.get("/teams", scorer(async (u) => ({ teams: await teams.list(u) })));
  app.post("/teams", admin(async (u, c) => teams.create(u, await readJson(c))));
  app.patch("/teams/:id", admin(async (u, c) => teams.edit(u, param(c), await readJson(c))));
  app.put("/teams/:id/order", admin(async (u, c) => teams.order(u, param(c), await readJson(c))));
  app.post("/teams/:id/players", admin(async (u, c) => teams.addPlayers(u, param(c), await readJson(c))));
  app.patch("/players/:id", admin(async (u, c) => teams.editPlayer(u, param(c), await readJson(c))));
  app.delete("/players/:id", admin((u, c) => teams.retirePlayer(u, param(c))));

  app.get("/people", admin((u, c) => people.list(u, c.req.query("search") ?? "", number(c.req.query("page"), 0))));
  app.post("/people/:id/mute", admin(async (u, c) => people.mute(u, param(c), (await readJson(c)).minutes)));
  app.post("/people/:id/role", owner(async (u, c) => people.setRole(u, param(c), (await readJson(c)).role)));
  app.post("/people/:id/reset-link", owner((u, c) => people.resetLink(u, param(c))));
  app.get("/chat", admin((_, c) => people.chat(c.req.query("match") ?? null)));
  app.post("/chat/:id/hide", admin(async (u, c) => people.hide(u, Number(param(c)), (await readJson(c)).hidden !== false)));

  app.get("/data", admin(() => insight.data()));
  app.get("/data/:table", admin((u, c) => insight.rows(u, param(c, "table"))));
  app.get("/health", admin(() => insight.health()));
  return app;
}
