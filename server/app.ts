import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { cors } from "hono/cors";
import { rememberGatewayToken, type Llm } from "./ai/llm.ts";
import type { Auth } from "./core/auth.ts";
import type { Db } from "./core/db.ts";
import { asRefusal } from "./core/errors.ts";
import type { Limit } from "./core/http.ts";
import { accountRoutes } from "./fan/account.ts";
import type { Matches } from "./fan/matches.ts";
import type { Push } from "./fan/push.ts";
import { fanRoutes } from "./fan/routes.ts";
import type { Bus } from "./realtime/bus.ts";
import { studioRoutes } from "./studio/routes.ts";

export interface Deps { db: Db; matches: Matches; auth: Auth; bus: Bus; push: Push; llm: Llm; limit: Limit }

export function createApp(deps: Deps) {
  const app = new Hono().basePath("/api");

  app.use("*", cors({ origin: "*", allowMethods: ["GET", "POST", "PATCH", "PUT", "DELETE"], allowHeaders: ["authorization", "content-type"], exposeHeaders: ["retry-after"] }));
  app.use("*", bodyLimit({ maxSize: 64 * 1024, onError: (c) => c.json({ error: "That request is too large." }, 413) }));
  app.use("*", async (c, next) => {
    rememberGatewayToken(c.req.header("x-vercel-oidc-token"));
    await next();
    c.header("cache-control", "no-store");
    c.header("x-content-type-options", "nosniff");
  });
  app.onError((err, c) => {
    const known = asRefusal(err);
    if (known) {
      if (known.extra.retryAfterMs) c.header("retry-after", String(Math.ceil(Number(known.extra.retryAfterMs) / 1000)));
      return c.json({ error: known.message, ...known.extra }, known.status as 400);
    }
    console.error(c.req.method, c.req.path, err);
    return c.json({ error: "Something went wrong on our side. Try again." }, 500);
  });
  app.notFound((c) => c.json({ error: "There is nothing at this address." }, 404));

  app.get("/health", (c) => c.json({ status: "ok" }));
  app.route("/", accountRoutes(deps));
  app.route("/", fanRoutes(deps));
  app.route("/studio", studioRoutes(deps));
  return app;
}
