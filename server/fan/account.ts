import { Hono } from "hono";
import type { Deps } from "../app.ts";
import { bearer, clientIp, readJson } from "../core/http.ts";

/** Signing up, logging in, and everything a fan can do with their own account. */
export function accountRoutes({ auth, matches, limit }: Deps) {
  const app = new Hono();
  app.post("/auth/signup", async (c) => {
    // High enough for a whole office or test run behind one address, low enough to stop a flood.
    await limit(`signup:${clientIp(c)}`, 200, 600_000, "Too many new accounts from this network. Try again in a few minutes.");
    return c.json(await auth.signup(await readJson(c)), 201);
  });
  app.post("/auth/login", async (c) => c.json(await auth.login(await readJson(c), clientIp(c))));
  app.post("/auth/reset", async (c) => c.json(await auth.reset(await readJson(c))));

  app.get("/me", async (c) => { const user = await auth.require(bearer(c)); return c.json({ user, ...(await matches.history(user.id)) }); });
  app.patch("/me", async (c) => { const user = await auth.require(bearer(c)); return c.json(await auth.rename(user, (await readJson(c)).name)); });
  app.post("/me/password", async (c) => { const user = await auth.require(bearer(c)); return c.json(await auth.changePassword(user, await readJson(c))); });
  app.delete("/me", async (c) => { const user = await auth.require(bearer(c)); await auth.remove(user, await readJson(c)); return c.json({ deleted: true }); });
  return app;
}
