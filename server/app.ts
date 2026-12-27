import express, { Router, type ErrorRequestHandler } from "express";
import { rememberGatewayToken, type Llm } from "./ai/llm.ts";
import type { Auth } from "./core/auth.ts";
import type { Db } from "./core/db.ts";
import { asRefusal } from "./core/errors.ts";
import { origin, type Limit } from "./core/http.ts";
import { accountRoutes } from "./fan/account.ts";
import type { Matches } from "./fan/matches.ts";
import type { Push } from "./fan/push.ts";
import { fanRoutes } from "./fan/routes.ts";
import type { Bus } from "./realtime/bus.ts";
import type { Send } from "./site/hooks.ts";
import { preview } from "./site/preview.ts";
import { siteRoutes } from "./site/routes.ts";
import { studioRoutes } from "./studio/routes.ts";

export interface Deps {
  db: Db;
  matches: Matches;
  auth: Auth;
  bus: Bus;
  push: Push;
  llm: Llm;
  limit: Limit;
  /** How webhooks go out, and how Google and GitHub are asked who someone is. Tests replace both. */
  send?: Send;
  web?: typeof fetch;
}

/** The whole HTTP API. A route that throws, or whose promise rejects, ends up in `onError`. */
export function createApp(deps: Deps) {
  const app = express();
  const api = Router();
  app.disable("x-powered-by");
  app.set("etag", false); // answers are live, so nothing here is worth caching

  api.use((req, res, next) => {
    rememberGatewayToken(req.get("x-vercel-oidc-token"));
    res.set({
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
      "access-control-allow-origin": "*",
      "access-control-expose-headers": "retry-after",
    });
    if (req.method !== "OPTIONS") return next();
    res
      .set({
        "access-control-allow-methods": "GET, POST, PATCH, PUT, DELETE",
        "access-control-allow-headers": "authorization, content-type",
        "access-control-max-age": "86400",
      })
      .sendStatus(204);
  });
  // Read as JSON whatever the content type says, so a client that forgets the header still works.
  api.use(express.json({ limit: "64kb", type: () => true }));

  api.get("/health", (_, res) => void res.json({ status: "ok" }));
  api.use(siteRoutes(deps));
  api.use(accountRoutes(deps));
  api.use(fanRoutes(deps));
  api.use("/studio", studioRoutes(deps));

  app.use("/api", api);
  app.get(["/match/:id", "/match/:id/:fixture"], async (req, res) => {
    const { id, fixture } = req.params as { id: string; fixture?: string };
    const match = fixture ? (await deps.matches.past(id, Number(fixture))).match : await deps.matches.info(id);
    res
      .type("html")
      .set("cache-control", "no-store")
      .send(preview(match, origin(req), req.path));
  });
  app.use((_, res) => void res.status(404).json({ error: "There is nothing at this address." }));
  app.use(onError);
  return app;
}

const onError: ErrorRequestHandler = (err, req, res, next) => {
  if (res.headersSent) return next(err);
  const known = asRefusal(err);
  if (known) {
    if (known.extra.retryAfterMs) res.set("retry-after", String(Math.ceil(Number(known.extra.retryAfterMs) / 1000)));
    return void res.status(known.status).json({ error: known.message, ...known.extra });
  }
  if (err?.type === "entity.too.large") return void res.status(413).json({ error: "That request is too large." });
  if (err?.type === "entity.parse.failed")
    return void res.status(400).json({ error: "Send the request body as JSON." });
  if (err?.status >= 400 && err?.status < 500)
    return void res.status(err.status).json({ error: "That request isn't valid." });
  console.error(req.method, req.path, err);
  res.status(500).json({ error: "Something went wrong on our side. Try again." });
};
