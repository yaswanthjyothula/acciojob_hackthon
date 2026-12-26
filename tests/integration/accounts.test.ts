import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Db } from "../../server/core/db.ts";
import { codeAt } from "../../server/core/two-factor.ts";
import { freshDb, http, startServer } from "../helpers.ts";

/** Two-step login, and Google and GitHub, against a stand-in for both. */
describe("accounts", () => {
  let lite: PGlite;
  let db: Db;
  let s: Awaited<ReturnType<typeof startServer>>;
  let call: ReturnType<typeof http>;
  let n = 0;
  let google: { email: string; name: string; email_verified: boolean };
  let sent: URLSearchParams | null = null;
  const PASS = "test-pass-1";
  const person = async () => {
    const email = `someone${++n}@test.dev`;
    const { body } = await call("POST", "/api/auth/signup", { email, password: PASS, name: `Person ${n}` });
    return { email, id: body.user.id as string, token: body.token as string };
  };
  const login = (email: string, code?: string) =>
    call("POST", "/api/auth/login", { email, password: PASS, ...(code ? { code } : {}) });

  beforeAll(async () => {
    Object.assign(process.env, { GOOGLE_CLIENT_ID: "test-id", GOOGLE_CLIENT_SECRET: "test-secret" });
    ({ lite, db } = await freshDb());
    await db.query("update krikbuzz.matches set next_ball_at = now() + interval '1 day'");
    s = await startServer(lite, db, undefined, {
      web: (async (url: any, init: any) => {
        if (String(url).includes("oauth2.googleapis.com/token")) {
          sent = init.body;
          return Response.json({ access_token: "from-google" });
        }
        return init.headers.authorization === "Bearer from-google"
          ? Response.json(google)
          : new Response("{}", { status: 401 });
      }) as typeof fetch,
    });
    call = http(s.url);
  }, 30_000);
  afterAll(async () => {
    delete process.env.GOOGLE_CLIENT_ID;
    delete process.env.GOOGLE_CLIENT_SECRET;
    await s.close();
  });

  /** Walks through the login as a browser would: out to Google, back with a code, and on to our page. */
  async function withGoogle(next = "/match/demo", change: (back: URL, cookie: string) => string = (_, c) => c) {
    const out = await fetch(`${s.url}/api/auth/google?next=${encodeURIComponent(next)}`, { redirect: "manual" });
    const to = new URL(out.headers.get("location")!);
    const back = new URL(to.searchParams.get("redirect_uri")!);
    back.searchParams.set("code", "one-time-code");
    back.searchParams.set("state", to.searchParams.get("state")!);
    const cookie = change(back, out.headers.get("set-cookie")!.split(";")[0]!);
    const end = await fetch(back, { redirect: "manual", headers: { cookie } });
    return {
      to,
      setCookie: out.headers.get("set-cookie")!,
      result: Object.fromEntries(new URLSearchParams(end.headers.get("location")!.split("#")[1])),
    };
  }

  it("says which logins are connected", async () => {
    expect((await call("GET", "/api/auth/providers")).body).toEqual({ google: true, github: false });
    expect((await call("GET", "/api/auth/github")).status).toBe(404);
    expect((await call("GET", "/api/auth/toString")).status).toBe(404);
  });

  it("makes an account from a confirmed Google address", async () => {
    google = { email: "Meera@Test.dev", name: "Meera Iyer", email_verified: true };
    const { to, setCookie, result } = await withGoogle("/studio");
    expect(to.searchParams.get("code_challenge_method")).toBe("S256");
    expect(setCookie).toMatch(/HttpOnly/i);
    expect(sent!.get("code_verifier")).toBeTruthy();
    expect(result.next).toBe("/studio");
    const me = (await call("GET", "/api/me", undefined, result.token)).body;
    expect(me).toMatchObject({
      user: { email: "meera@test.dev", name: "Meera Iyer", role: "fan" },
      security: { password: false, linked: ["google"] },
    });
    expect((await withGoogle()).result.token).toBeTruthy(); // and the second time, the same account
    expect((await db.query("select count(*)::int as n from krikbuzz.users where email = 'meera@test.dev'"))[0]!.n).toBe(
      1,
    );
  });

  it("refuses a login that was started in another browser, or sent somewhere else", async () => {
    google = { email: "x@test.dev", name: "X", email_verified: true };
    expect((await withGoogle("/", () => "kb_login=somebody-elses")).result).toEqual({
      problem: expect.stringContaining("didn't finish"),
    });
    expect(
      (
        await withGoogle("/", (back, c) => {
          back.searchParams.set("state", "made-up");
          return c;
        })
      ).result.problem,
    ).toBeTruthy();
    for (const bad of ["https://evil.test", "//evil.test", "/\\evil.test", "javascript:alert(1)"])
      expect((await withGoogle(bad)).result.next).toBe("/match/demo");
    google.email_verified = false;
    expect((await withGoogle()).result.problem).toContain("Confirm your email");
  });

  it("turns off a password chosen by someone who never proved the address was theirs", async () => {
    const squatter = await person();
    google = { email: squatter.email, name: "Real Owner", email_verified: true };
    const { token } = (await withGoogle()).result;
    expect((await call("GET", "/api/me", undefined, token)).body.user.id).toBe(squatter.id);
    expect((await login(squatter.email)).status).toBe(401);
    expect((await call("GET", "/api/me", undefined, squatter.token)).status).toBe(401);
    // The owner can set a password of their own, confirming with their address.
    expect((await call("POST", "/api/me/password", { current: "wrong", password: PASS }, token)).status).toBe(400);
    expect((await call("POST", "/api/me/password", { current: squatter.email, password: PASS }, token)).status).toBe(
      200,
    );
    expect((await login(squatter.email)).status).toBe(200);
  });

  it("asks for a code once two-step login is on, and takes each code once", async () => {
    const p = await person();
    const step = () => Math.floor(Date.now() / 30_000);
    const { secret, uri } = (await call("POST", "/api/me/two-factor", {}, p.token)).body;
    expect(uri).toContain(`secret=${secret}`);
    expect((await login(p.email)).status).toBe(200); // offered, but not on yet
    expect((await call("POST", "/api/me/two-factor/on", { code: "000000" }, p.token)).status).toBe(400);
    const { codes } = (await call("POST", "/api/me/two-factor/on", { code: codeAt(secret, step() - 1) }, p.token)).body;
    expect(codes).toHaveLength(8);
    expect(await login(p.email)).toMatchObject({ status: 401, body: { code: "two_factor" } });
    const now = codeAt(secret, step());
    expect((await login(p.email, now)).status).toBe(200);
    expect((await login(p.email, now)).status).toBe(401);
    expect((await login(p.email, codes[0])).status).toBe(200);
    expect((await login(p.email, codes[0])).status).toBe(401);
    expect((await call("GET", "/api/me", undefined, p.token)).body.security).toMatchObject({
      twoFactor: true,
      codesLeft: 7,
    });
    google = { email: p.email, name: "P", email_verified: true };
    expect((await withGoogle()).result.problem).toContain("Two-step login is on");
    expect((await call("POST", "/api/me/two-factor/off", { code: codes[1] }, p.token)).status).toBe(200);
    expect((await login(p.email)).status).toBe(200);
  });

  it("never stores a readable recovery code, or shows a secret again", async () => {
    const p = await person();
    const { secret } = (await call("POST", "/api/me/two-factor", {}, p.token)).body;
    const { codes } = (
      await call("POST", "/api/me/two-factor/on", { code: codeAt(secret, Math.floor(Date.now() / 30_000)) }, p.token)
    ).body;
    const row = JSON.stringify((await db.query("select recovery from krikbuzz.users where id = $1", [p.id]))[0]);
    for (const c of codes) expect(row).not.toContain(c.replace("-", ""));
    expect(JSON.stringify((await call("GET", "/api/me", undefined, p.token)).body)).not.toContain(secret);
    expect((await call("POST", "/api/me/two-factor", {}, p.token)).status).toBe(409);
  });
});
