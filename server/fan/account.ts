import { Router } from "express";
import type { Deps } from "../app.ts";
import { bearer, body, clientIp } from "../core/http.ts";

/** Signing up, logging in, and everything a fan can do with their own account. */
export function accountRoutes({ auth, matches, limit }: Deps) {
  const r = Router();
  r.post("/auth/signup", async (req, res) => {
    // High enough for a whole office or test run behind one address, low enough to stop a flood.
    await limit(`signup:${clientIp(req)}`, 200, 600_000, "Too many new accounts from this network. Try again in a few minutes.");
    res.status(201).json(await auth.signup(body(req)));
  });
  r.post("/auth/login", async (req, res) => void res.json(await auth.login(body(req), clientIp(req))));
  r.post("/auth/reset", async (req, res) => void res.json(await auth.reset(body(req))));

  r.get("/me", async (req, res) => { const user = await auth.require(bearer(req)); res.json({ user, ...(await matches.history(user.id)) }); });
  r.patch("/me", async (req, res) => { const user = await auth.require(bearer(req)); res.json(await auth.rename(user, body(req).name)); });
  r.post("/me/password", async (req, res) => { const user = await auth.require(bearer(req)); res.json(await auth.changePassword(user, body(req))); });
  r.delete("/me", async (req, res) => { const user = await auth.require(bearer(req)); await auth.remove(user, body(req)); res.json({ deleted: true }); });
  return r;
}
