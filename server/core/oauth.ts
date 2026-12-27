import { createHash, randomBytes } from "node:crypto";
import { SignJWT, jwtVerify } from "jose";
import type { Auth } from "./auth.ts";
import { HttpError } from "./errors.ts";

type Get = <T>(url: string) => Promise<T>;
interface Provider {
  name: string;
  authorize: string;
  token: string;
  scope: string;
  /** Only an address the provider has checked counts. */
  who(get: Get): Promise<{ email: string; name: string } | null>;
}

const PROVIDERS: Record<string, Provider> = {
  google: {
    name: "Google",
    authorize: "https://accounts.google.com/o/oauth2/v2/auth",
    token: "https://oauth2.googleapis.com/token",
    scope: "openid email profile",
    async who(get) {
      const u = await get<{ email: string; email_verified: boolean; name?: string }>(
        "https://openidconnect.googleapis.com/v1/userinfo",
      );
      return u.email_verified ? { email: u.email, name: u.name ?? "" } : null;
    },
  },
  github: {
    name: "GitHub",
    authorize: "https://github.com/login/oauth/authorize",
    token: "https://github.com/login/oauth/access_token",
    scope: "read:user user:email",
    async who(get) {
      const [u, emails] = await Promise.all([
        get<{ login: string; name: string | null }>("https://api.github.com/user"),
        get<{ email: string; primary: boolean; verified: boolean }[]>("https://api.github.com/user/emails"),
      ]);
      const main = emails.find((e) => e.primary && e.verified);
      return main ? { email: main.email, name: u.name || u.login } : null;
    },
  },
};

const keys = (id: string) => ({
  id: process.env[`${id.toUpperCase()}_CLIENT_ID`],
  secret: process.env[`${id.toUpperCase()}_CLIENT_SECRET`],
});

const challenge = (verifier: string) => createHash("sha256").update(verifier).digest("base64url");
/** Only a page of this site. A full address here could send a fresh login somewhere else. */
const page = (next: unknown) =>
  typeof next === "string" && /^\/(?![/\\])[\w\-./?=&%#]*$/.test(next) ? next : "/match/demo";

/** Logging in with Google or GitHub. Each is on only when its keys are set, so the app runs fine without them. */
export class OAuth {
  constructor(
    private auth: Auth,
    private web: typeof fetch = fetch,
  ) {}

  ready = () => Object.fromEntries(Object.keys(PROVIDERS).map((id) => [id, !!(keys(id).id && keys(id).secret)]));
  private provider(id: string) {
    const p = Object.hasOwn(PROVIDERS, id) ? PROVIDERS[id]! : null;
    if (!p) throw new HttpError(404, "There is nothing at this address.");
    if (!this.ready()[id]) throw new HttpError(404, `${p.name} login isn't connected on this site.`);
    return p;
  }

  /** The verifier stays in this browser's cookie. Only its hash travels, so a stolen link or code is useless elsewhere. */
  async start(id: string, next: unknown, origin: string) {
    const p = this.provider(id);
    const verifier = randomBytes(32).toString("base64url");
    const state = await new SignJWT({ p: id, n: challenge(verifier), next: page(next) })
      .setProtectedHeader({ alg: "HS256" })
      .setAudience("oauth")
      .setExpirationTime("10m")
      .sign(await this.auth.key());
    const q = new URLSearchParams({
      client_id: keys(id).id!,
      redirect_uri: `${origin}/api/auth/${id}/callback`,
      response_type: "code",
      scope: p.scope,
      state,
      code_challenge: challenge(verifier),
      code_challenge_method: "S256",
    });
    return { url: `${p.authorize}?${q}`, verifier };
  }

  async finish(id: string, q: { code?: string; state?: string }, verifier: string | undefined, origin: string) {
    const p = this.provider(id);
    const claim = await jwtVerify(q.state ?? "", await this.auth.key(), {
      algorithms: ["HS256"],
      audience: "oauth",
    }).then(
      (r) => r.payload,
      () => null,
    );
    if (!q.code || !verifier || claim?.p !== id || claim.n !== challenge(verifier))
      throw new HttpError(400, `The ${p.name} login didn't finish. Try again.`);
    const call = async <T>(url: string, init: RequestInit = {}) => {
      const r = await this.web(url, {
        ...init,
        headers: { accept: "application/json", "user-agent": "Krikbuzz-Live", ...init.headers },
        signal: AbortSignal.timeout(8000),
      });
      if (!r.ok) throw new HttpError(502, `${p.name} didn't answer properly. Try again.`);
      return (await r.json()) as T;
    };
    const { access_token } = await call<{ access_token?: string }>(p.token, {
      method: "POST",
      body: new URLSearchParams({
        grant_type: "authorization_code",
        client_id: keys(id).id!,
        client_secret: keys(id).secret!,
        code: q.code,
        redirect_uri: `${origin}/api/auth/${id}/callback`,
        code_verifier: verifier,
      }),
    });
    if (!access_token) throw new HttpError(400, `The ${p.name} login didn't finish. Try again.`);
    const who = await p.who((url) => call(url, { headers: { authorization: `Bearer ${access_token}` } }));
    if (!who) throw new HttpError(403, `Confirm your email address with ${p.name} first.`);
    return { ...(await this.auth.enter(id, who.email, who.name)), next: page(claim.next) };
  }
}
