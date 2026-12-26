import { createHash, randomBytes, scrypt as scryptCb, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { SignJWT, jwtVerify } from "jose";
import type { Role, User } from "../../shared/types.ts";
import { keyOwner, looksLikeKey } from "../site/keys.ts";
import type { Db } from "./db.ts";
import { HttpError } from "./errors.ts";
import { newRecoveryCodes, newSecret, recoveryHash, stepOf } from "./two-factor.ts";
import { brokenRules } from "./words.ts";

const scrypt = promisify(scryptCb) as (pw: string, salt: Buffer, len: number) => Promise<Buffer>;

export async function hashPassword(password: string) {
  const salt = randomBytes(16);
  return `scrypt$${salt.toString("base64")}$${(await scrypt(password, salt, 32)).toString("base64")}`;
}

export async function checkPassword(password: string, stored: string) {
  const [, salt, hash] = stored.split("$");
  const want = Buffer.from(hash ?? "", "base64");
  const got = await scrypt(password, Buffer.from(salt ?? "", "base64"), 32);
  return want.length === got.length && timingSafeEqual(want, got);
}

const USER = `u.id, u.email, u.name, u.role, u.shared, u.muted_until as "mutedUntil",
  (u.role <> 'fan' or exists (select 1 from krikbuzz.match_scorers s where s.user_id = u.id)
    or exists (select 1 from krikbuzz.matches m where m.created_by = u.id and not m.archived)) as studio`;
/** Changes when the password does, so a reset link works once. */
const fingerprint = (hash: string) => createHash("sha256").update(hash).digest("hex").slice(0, 16);
const SHARED = "This is a shared test login, so it can't be changed. Sign up for your own account to try this.";
/** Stored instead of a hash for people who only log in with Google or GitHub. No password matches it. */
const NO_PASSWORD = "none";
let decoy: Promise<string> | undefined;

export class Auth {
  private secret?: Promise<Uint8Array>;
  constructor(private db: Db) {}

  key() {
    this.secret ??= this.db
      .query<{ value: string }>("select value from krikbuzz.config where key = 'jwt_secret'")
      .then((r) => new TextEncoder().encode(r[0]!.value))
      .catch((err) => {
        this.secret = undefined;
        throw err;
      });
    return this.secret;
  }

  /** Every token carries the account's session version. Raising that number logs every device out. */
  private async issue(id: string) {
    const [row] = await this.db.query<User & { v: number }>(
      `select ${USER}, u.session_version as v from krikbuzz.users u where u.id = $1`,
      [id],
    );
    const { v, ...user } = row!;
    const token = await new SignJWT({ name: user.name, role: user.role, v })
      .setProtectedHeader({ alg: "HS256" })
      .setSubject(user.id)
      .setIssuedAt()
      .setExpirationTime("7d")
      .sign(await this.key());
    return { token, user: user as User };
  }

  private password(value: unknown) {
    if (typeof value !== "string" || value.length < 6 || value.length > 200)
      throw new HttpError(400, "Use a password of at least 6 characters.");
    return value;
  }
  private name(value: unknown) {
    const name = typeof value === "string" ? value.replace(/\s+/g, " ").trim() : "";
    if (!name || name.length > 40) throw new HttpError(400, "Enter a name of up to 40 characters.");
    if (brokenRules(name)) throw new HttpError(400, "Other fans will see that name. Choose a different one.");
    return name;
  }

  async signup(body: any) {
    const email = typeof body?.email === "string" ? body.email.trim().toLowerCase() : "";
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 200)
      throw new HttpError(400, "Enter a valid email address.");
    const password = this.password(body?.password);
    const name = this.name(body?.name);
    // The role is never read from the request. Everyone who signs up is a fan.
    const [row] = await this.db.query(
      "insert into krikbuzz.users (email, name, password_hash) values ($1, $2, $3) on conflict (email) do nothing returning id",
      [email, name, await hashPassword(password)],
    );
    if (!row) throw new HttpError(409, "That email already has an account. Log in instead.");
    return this.issue(row.id);
  }

  /** Wrong guesses are counted per email and address, so a stranger can't lock the real owner out. */
  async login(body: any, ip = "local") {
    const email = typeof body?.email === "string" ? body.email.trim().toLowerCase() : "";
    const password = typeof body?.password === "string" ? body.password.slice(0, 200) : "";
    if (!email || !password) throw new HttpError(400, "Enter your email and password.");
    const bucket = `login:${ip}:${email}`;
    const [found] = await this.db.query(
      `select (select count(*)::int from krikbuzz.rate_events where bucket = $2 and at > clock_timestamp() - interval '10 minutes') as misses,
      u.id, u.password_hash, u.totp_on from (values (1)) one (x) left join krikbuzz.users u on u.email = $1`,
      [email, bucket],
    );
    if (found!.misses >= 10) throw new HttpError(429, "Too many wrong passwords. Try again in a few minutes.");
    // Hash even when the email is unknown, so timing does not reveal who has an account.
    decoy ??= hashPassword("decoy");
    const miss = async (message: string) => {
      await this.db.query("insert into krikbuzz.rate_events (bucket) values ($1)", [bucket]);
      return new HttpError(401, message);
    };
    if (!(await checkPassword(password, found!.password_hash ?? (await decoy))) || !found!.id)
      throw await miss("That email and password don't match.");
    if (found!.totp_on) {
      if (!body.code) throw new HttpError(401, "Enter the code from your authenticator app.", { code: "two_factor" });
      if (!(await this.codeWorks(found!.id, body.code)))
        throw await miss("That code isn't right, or it was already used. Wait for the next one.");
    }
    return this.issue(found!.id);
  }

  /** Google or GitHub has confirmed that whoever is logging in owns this address. */
  async enter(provider: string, address: string, fullName: string) {
    const email = address.trim().toLowerCase();
    const [found] = await this.db.query("select id, shared, linked, totp_on from krikbuzz.users where email = $1", [
      email,
    ]);
    if (!found) {
      const given = fullName.replace(/\s+/g, " ").trim().slice(0, 40);
      const name = given && !brokenRules(given) ? given : "Cricket fan";
      const [made] = await this.db.query(
        "insert into krikbuzz.users (email, name, password_hash, linked) values ($1, $2, $3, array[$4]) returning id",
        [email, name, NO_PASSWORD, provider],
      );
      return this.issue(made!.id);
    }
    if (found.shared) throw new HttpError(403, SHARED);
    if (found.totp_on) throw new HttpError(403, "Two-step login is on for this account. Use your password and a code.");
    // Nobody proved they owned this address when they chose its password, so that password stops working now.
    if (!found.linked.length)
      await this.db.query(
        "update krikbuzz.users set linked = array[$2], password_hash = $3, session_version = session_version + 1 where id = $1",
        [found.id, provider, NO_PASSWORD],
      );
    else if (!found.linked.includes(provider))
      await this.db.query("update krikbuzz.users set linked = linked || $2 where id = $1", [found.id, provider]);
    return this.issue(found.id);
  }

  /** What the account page shows about how this person logs in. */
  async security(user: User) {
    const [r] = await this.db.query(
      `select totp_on as "twoFactor", password_hash <> $2 as password, linked, cardinality(recovery) as "codesLeft" from krikbuzz.users where id = $1`,
      [user.id, NO_PASSWORD],
    );
    return r as { twoFactor: boolean; password: boolean; linked: string[]; codesLeft: number };
  }

  /** A code from the app, or a recovery code. Either one works once. */
  private async codeWorks(id: string, given: unknown) {
    const code = String(given).replace(/\s/g, "");
    const [u] = await this.db.query("select totp_secret from krikbuzz.users where id = $1", [id]);
    const step = /^\d{6}$/.test(code) && u?.totp_secret ? stepOf(u.totp_secret, code) : null;
    const used =
      step !== null
        ? await this.db.query("update krikbuzz.users set totp_used = $2 where id = $1 and totp_used < $2 returning 1", [
            id,
            step,
          ])
        : await this.db.query(
            "update krikbuzz.users set recovery = array_remove(recovery, $2) where id = $1 and $2 = any (recovery) returning 1",
            [id, recoveryHash(code)],
          );
    return used.length > 0;
  }
  /** Makes the secret. Nothing changes at login until a code proves the app has it. */
  async offerTwoFactor(user: User) {
    if (user.shared) throw new HttpError(403, SHARED);
    if (!(await this.security(user)).password)
      throw new HttpError(409, "Set a password first. Two-step login protects your password.");
    const secret = newSecret();
    const rows = await this.db.query(
      "update krikbuzz.users set totp_secret = $2, totp_used = 0 where id = $1 and not totp_on returning 1",
      [user.id, secret],
    );
    if (!rows.length) throw new HttpError(409, "Two-step login is already on.");
    return {
      secret,
      uri: `otpauth://totp/${encodeURIComponent(`Krikbuzz Live:${user.email}`)}?secret=${secret}&issuer=${encodeURIComponent("Krikbuzz Live")}`,
    };
  }
  async startTwoFactor(user: User, body: any) {
    if ((await this.security(user)).twoFactor || !(await this.codeWorks(user.id, body?.code)))
      throw new HttpError(400, "That code isn't right. Check your phone's clock, then use the next code.");
    const codes = newRecoveryCodes();
    await this.db.query("update krikbuzz.users set totp_on = true, recovery = $2 where id = $1", [
      user.id,
      codes.map(recoveryHash),
    ]);
    return { codes };
  }
  async stopTwoFactor(user: User, body: any) {
    if (!(await this.codeWorks(user.id, body?.code)))
      throw new HttpError(400, "That code isn't right, or it was already used. Wait for the next one.");
    await this.db.query(
      "update krikbuzz.users set totp_on = false, totp_secret = null, recovery = '{}' where id = $1",
      [user.id],
    );
    return { off: true };
  }

  /** The role comes from the database on every call, so demoting an admin works at once. */
  async user(header: string | undefined): Promise<User | null> {
    const token = header?.match(/^Bearer (.+)$/i)?.[1];
    if (!token) return null;
    if (looksLikeKey(token)) {
      const id = await keyOwner(this.db, token);
      return id
        ? ((await this.db.query<User>(`select ${USER} from krikbuzz.users u where u.id = $1`, [id]))[0] ?? null)
        : null;
    }
    try {
      const { payload } = await jwtVerify(token, await this.key(), { algorithms: ["HS256"] });
      if (typeof payload.v !== "number") return null; // a reset or email link is signed with the same key, but isn't a login
      const [row] = await this.db.query<User & { v: number }>(
        `select ${USER}, u.session_version as v from krikbuzz.users u where u.id = $1`,
        [payload.sub],
      );
      if (!row || row.v !== payload.v) return null;
      const { v: _, ...user } = row;
      return user;
    } catch (err: any) {
      if (err?.code?.startsWith?.("ERR_J")) return null;
      throw err;
    }
  }

  async require(header: string | undefined, role: Role = "fan"): Promise<User> {
    const user = await this.user(header);
    if (!user) throw new HttpError(401, "Log in first.");
    if (role === "admin" && user.role === "fan") throw new HttpError(403, "Only an admin can do that.");
    if (role === "owner" && user.role !== "owner") throw new HttpError(403, "Only the owner can do that.");
    return user;
  }

  async rename(user: User, name: unknown) {
    if (user.shared) throw new HttpError(403, SHARED);
    await this.db.query("update krikbuzz.users set name = $2 where id = $1", [user.id, this.name(name)]);
    return this.issue(user.id);
  }

  private async confirm(user: User, password: unknown) {
    if (user.shared) throw new HttpError(403, SHARED);
    const [row] = await this.db.query("select password_hash from krikbuzz.users where id = $1", [user.id]);
    if (row!.password_hash === NO_PASSWORD) {
      if (String(password).trim().toLowerCase() !== user.email)
        throw new HttpError(400, "Type your email address to confirm.");
      return;
    }
    if (typeof password !== "string" || !(await checkPassword(password.slice(0, 200), row!.password_hash)))
      throw new HttpError(400, "That isn't your current password.");
  }
  /** Logs out every other device. The caller gets a fresh token. */
  async changePassword(user: User, body: any) {
    const next = this.password(body?.password);
    await this.confirm(user, body?.current);
    return this.setPassword(user.id, next);
  }
  private async setPassword(id: string, password: string) {
    await this.db.query(
      "update krikbuzz.users set password_hash = $2, session_version = session_version + 1 where id = $1",
      [id, await hashPassword(password)],
    );
    return this.issue(id);
  }

  /** Predictions and messages go with the account. The activity log keeps what was done, without the name. */
  async remove(user: User, body: any) {
    await this.confirm(user, body?.password);
    if (user.role === "owner")
      throw new HttpError(409, "The owner's account can't be deleted. Make someone else the owner first.");
    await this.db.query("update krikbuzz.audit set user_name = 'Deleted account' where user_id = $1", [user.id]);
    // These two are kept by email, because people without an account use them as well.
    await this.db.query("delete from krikbuzz.requests where email = $1", [user.email]);
    await this.db.query("delete from krikbuzz.email_choices where email = $1", [user.email]);
    await this.db.query("delete from krikbuzz.users where id = $1", [user.id]);
  }

  /** There is no email service, so the owner makes a link and passes it on. It works once, for an hour. */
  async resetToken(id: string) {
    const [row] = await this.db.query("select password_hash, shared from krikbuzz.users where id = $1", [id]);
    if (!row) throw new HttpError(404, "There is no such account.");
    if (row.shared) throw new HttpError(403, "The shared test logins keep their published passwords.");
    return new SignJWT({ fp: fingerprint(row.password_hash) })
      .setProtectedHeader({ alg: "HS256" })
      .setSubject(id)
      .setAudience("reset")
      .setExpirationTime("1h")
      .sign(await this.key());
  }
  async reset(body: any) {
    const password = this.password(body?.password);
    const claim = await jwtVerify(String(body?.token ?? ""), await this.key(), {
      algorithms: ["HS256"],
      audience: "reset",
    }).then(
      (r) => r.payload,
      () => null,
    );
    const [row] = claim
      ? await this.db.query("select password_hash from krikbuzz.users where id = $1", [claim.sub])
      : [];
    if (!row || fingerprint(row.password_hash) !== claim!.fp)
      throw new HttpError(400, "That link has expired or was already used.");
    return this.setPassword(claim!.sub!, password);
  }
}
