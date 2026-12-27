import { Router } from "express";
import type { Deps } from "../app.ts";
import { bearer, body, clientIp, origin, param, query } from "../core/http.ts";
import { HttpError } from "../core/errors.ts";
import { OAuth } from "../core/oauth.ts";

/** Signing up, logging in, and everything a fan can do with their own account. */
export function accountRoutes({ auth, matches, limit, web }: Deps) {
  const r = Router();
  const oauth = new OAuth(auth, web);
  r.post("/auth/signup", async (req, res) => {
    // High enough for a whole office or test run behind one address, low enough to stop a flood.
    await limit(
      `signup:${clientIp(req)}`,
      200,
      600_000,
      "Too many new accounts from this network. Try again in a few minutes.",
    );
    res.status(201).json(await auth.signup(body(req)));
  });
  r.post("/auth/login", async (req, res) => void res.json(await auth.login(body(req), clientIp(req))));
  r.post("/auth/reset", async (req, res) => void res.json(await auth.reset(body(req))));

  r.get("/auth/providers", (_, res) => void res.json(oauth.ready()));
  r.get("/auth/:provider", async (req, res) => {
    const { url, verifier } = await oauth.start(param(req, "provider"), query(req, "next"), origin(req));
    res
      .cookie("kb_login", verifier, {
        httpOnly: true,
        sameSite: "lax",
        secure: origin(req).startsWith("https"),
        path: "/api/auth",
        maxAge: 600_000,
      })
      .redirect(url);
  });
  // The login goes back to our own page after a #, which browsers never send to a server or write in a log.
  r.get("/auth/:provider/callback", async (req, res) => {
    const verifier = req.get("cookie")?.match(/(?:^|; )kb_login=([\w-]+)/)?.[1];
    res.clearCookie("kb_login", { path: "/api/auth" });
    try {
      const { token, next } = await oauth.finish(
        param(req, "provider"),
        { code: query(req, "code"), state: query(req, "state") },
        verifier,
        origin(req),
      );
      res.redirect(`/login#${new URLSearchParams({ token, next })}`);
    } catch (err) {
      if (!(err instanceof HttpError)) console.error("social login:", err);
      const why = err instanceof HttpError ? err.message : "That login didn't work. Try again, or use your email.";
      res.redirect(`/login#${new URLSearchParams({ problem: why })}`);
    }
  });

  r.get("/me", async (req, res) => {
    const user = await auth.require(bearer(req));
    res.json({ user, ...(await matches.history(user.id)), security: await auth.security(user) });
  });
  r.patch("/me", async (req, res) => {
    const user = await auth.require(bearer(req));
    res.json(await auth.rename(user, body(req).name));
  });
  r.post("/me/password", async (req, res) => {
    const user = await auth.require(bearer(req));
    res.json(await auth.changePassword(user, body(req)));
  });
  r.post(
    "/me/two-factor",
    async (req, res) => void res.json(await auth.offerTwoFactor(await auth.require(bearer(req)))),
  );
  r.post("/me/two-factor/on", async (req, res) => {
    const user = await auth.require(bearer(req));
    await limit(`code:${user.id}`, 10, 600_000, "Too many tries. Wait a few minutes.");
    res.json(await auth.startTwoFactor(user, body(req)));
  });
  r.post("/me/two-factor/off", async (req, res) => {
    const user = await auth.require(bearer(req));
    await limit(`code:${user.id}`, 10, 600_000, "Too many tries. Wait a few minutes.");
    res.json(await auth.stopTwoFactor(user, body(req)));
  });
  r.delete("/me", async (req, res) => {
    const user = await auth.require(bearer(req));
    await auth.remove(user, body(req));
    res.json({ deleted: true });
  });
  return r;
}
