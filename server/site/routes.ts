import { Router, type RequestHandler } from "express";
import type { User } from "../../shared/types.ts";
import type { Deps } from "../app.ts";
import { HttpError } from "../core/errors.ts";
import { bearer, body, clientIp, fromDatabase, origin, param, query } from "../core/http.ts";
import { calendar, scorecardCsv } from "./feeds.ts";
import { Hooks } from "./hooks.ts";
import { Keys, looksLikeKey } from "./keys.ts";
import { Requests } from "./requests.ts";
import { Status } from "./status.ts";

/** What the public pages call, the files other apps read, and Studio's Inbox and Connections. */
export function siteRoutes({ db, auth, matches, limit, send }: Deps) {
  const requests = new Requests(db, auth),
    status = new Status(db),
    keys = new Keys(db),
    hooks = new Hooks(db, matches, send);
  const r = Router();

  r.get("/site/facts", async (_, res) => void res.json(await status.facts()));
  r.get("/site/status", async (_, res) => void res.json(await status.read()));
  r.get("/site/demo-times", async (_, res) => void res.json({ taken: await requests.taken() }));
  for (const kind of ["demo", "support", "report", "reset"] as const) {
    r.post(`/site/${kind}`, async (req, res) => {
      await limit(
        `request:${clientIp(req)}`,
        8,
        600_000,
        "That's a lot of messages in a few minutes. Try again shortly.",
      );
      res
        .status(201)
        .json({
          received: true,
          ...(kind === "demo" ? await requests.send(kind, body(req)) : (await requests.send(kind, body(req)), {})),
        });
    });
  }
  r.get(
    "/site/email-choices",
    async (req, res) => void res.json(await requests.choices(await auth.user(bearer(req)), req.get("x-email-token"))),
  );
  r.put(
    "/site/email-choices",
    async (req, res) => void res.json(await requests.choose(await auth.user(bearer(req)), body(req))),
  );
  r.post("/site/unsubscribe", async (req, res) => {
    await limit(
      `unsubscribe:${clientIp(req)}`,
      20,
      600_000,
      "That's a lot of addresses in a few minutes. Try again shortly.",
    );
    res.json(await requests.stop(body(req)));
  });

  r.get("/matches/calendar.ics", async (req, res) => {
    const [site] = await db.query("select value from krikbuzz.config where key = 'site_url'");
    res.type("text/calendar; charset=utf-8").send(await calendar(db, site?.value ?? origin(req)));
  });
  r.get(
    "/matches/:id/scorecard.csv",
    async (req, res) => void res.type("text/csv; charset=utf-8").send(scorecardCsv(await matches.snapshot(param(req)))),
  );

  type Run = (user: User, req: Parameters<RequestHandler>[0]) => Promise<unknown>;
  const person =
    (role: "fan" | "admin", run: Run): RequestHandler =>
    async (req, res) => {
      // A key that could make more keys would be hard to take back.
      if (looksLikeKey(bearer(req)?.replace(/^Bearer /i, "") ?? ""))
        throw new HttpError(403, "Log in to Studio for this. An API key can't be used here.");
      res.json(await run(await auth.require(bearer(req), role), req));
    };
  r.get(
    "/studio/inbox",
    person("admin", async (u, req) => ({ items: await requests.list(u, query(req, "done") === "1") })),
  );
  r.post(
    "/studio/inbox/:id",
    person("admin", (u, req) => requests.close(u, Number(param(req)), body(req).done !== false)),
  );
  r.get(
    "/studio/keys",
    person("fan", async (u) => ({ keys: await keys.list(u) })),
  );
  r.post(
    "/studio/keys",
    person("fan", (u, req) => keys.create(u, body(req))),
  );
  r.delete(
    "/studio/keys/:id",
    person("fan", (u, req) => keys.revoke(u, param(req))),
  );
  r.get(
    "/studio/hooks",
    person("fan", async (u) => ({ hooks: await hooks.list(u) })),
  );
  r.post(
    "/studio/hooks",
    person("fan", (u, req) => hooks.create(u, body(req))),
  );
  r.delete(
    "/studio/hooks/:id",
    person("fan", (u, req) => hooks.remove(u, param(req))),
  );
  r.get(
    "/studio/hooks/:id/deliveries",
    person("fan", async (u, req) => ({ deliveries: await hooks.history(u, param(req)) })),
  );
  r.post(
    "/studio/hooks/:id/test",
    person("fan", async (u, req) => {
      await limit(`hook:${u.id}`, 10, 60_000, "That's a lot of tests. Wait a minute, then try again.");
      return hooks.test(u, param(req));
    }),
  );

  // The database calls these two on a timer, and right after an event. Nobody else can.
  r.post("/internal/deliver", async (req, res) => {
    await fromDatabase(db, req);
    res.json({ sent: await hooks.deliver() });
  });
  r.post("/internal/check", async (req, res) => {
    await fromDatabase(db, req);
    res.json(await status.check(String(body(req).at)));
  });
  return r;
}
