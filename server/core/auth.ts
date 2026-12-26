import { createHash, randomBytes, scrypt as scryptCb, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { SignJWT, jwtVerify } from "jose";
import type { Role, User } from "../../shared/types.ts";
import type { Db } from "./db.ts";
import { HttpError } from "./errors.ts";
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
  (u.role <> 'fan' or exists (select 1 from krikbuzz.match_scorers s where s.user_id = u.id)) as studio`;
/** Changes when the password does, so a reset link works once. */
const fingerprint = (hash: string) => createHash("sha256").update(hash).digest("hex").slice(0, 16);
const SHARED = "This is a shared test login, so it can't be changed. Sign up for your own account to try this.";
let decoy: Promise<string> | undefined;

export class Auth {
  private secret?: Promise<Uint8Array>;
  constructor(private db: Db) {}

  private key() {
    this.secret ??= this.db
      .query<{ value: string }>("select value from krikbuzz.config where key = 'jwt_secret'")
      .then((r) => new TextEncoder().encode(r[0]!.value))
      .catch((err) => { this.secret = undefined; throw err; });
    return this.secret;
  }

  /** Every token carries the account's session version. Raising that number logs every device out. */
  private async issue(id: string) {
    const [row] = await this.db.query<User & { v: number }>(`select ${USER}, u.session_version as v from krikbuzz.users u where u.id = $1`, [id]);
    const { v, ...user } = row!;
    const token = await new SignJWT({ name: user.name, role: user.role, v })
      .setProtectedHeader({ alg: "HS256" }).setSubject(user.id).setIssuedAt().setExpirationTime("7d")
      .sign(await this.key());
    return { token, user: user as User };
  }

  private password(value: unknown) {
    if (typeof value !== "string" || value.length < 6 || value.length > 200) throw new HttpError(400, "Use a password of at least 6 characters.");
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
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 200) throw new HttpError(400, "Enter a valid email address.");
    const password = this.password(body?.password), name = this.name(body?.name);
    // The role is never read from the request. Everyone who signs up is a fan.
    const [row] = await this.db.query("insert into krikbuzz.users (email, name, password_hash) values ($1, $2, $3) on conflict (email) do nothing returning id",
      [email, name, await hashPassword(password)]);
    if (!row) throw new HttpError(409, "That email already has an account. Log in instead.");
    return this.issue(row.id);
  }

  /** Wrong guesses are counted per email and address, so a stranger can't lock the real owner out. */
  async login(body: any, ip = "local") {
    const email = typeof body?.email === "string" ? body.email.trim().toLowerCase() : "";
    const password = typeof body?.password === "string" ? body.password.slice(0, 200) : "";
    if (!email || !password) throw new HttpError(400, "Enter your email and password.");
    const bucket = `login:${ip}:${email}`;
    const [found] = await this.db.query(`select (select count(*)::int from krikbuzz.rate_events where bucket = $2 and at > clock_timestamp() - interval '10 minutes') as misses,
      u.id, u.password_hash from (values (1)) one (x) left join krikbuzz.users u on u.email = $1`, [email, bucket]);
    if (found!.misses >= 10) throw new HttpError(429, "Too many wrong passwords. Try again in a few minutes.");
    // Hash even when the email is unknown, so timing does not reveal who has an account.
    decoy ??= hashPassword("decoy");
    if (!(await checkPassword(password, found!.password_hash ?? (await decoy))) || !found!.id) {
      await this.db.query("insert into krikbuzz.rate_events (bucket) values ($1)", [bucket]);
      throw new HttpError(401, "That email and password don't match.");
    }
    return this.issue(found!.id);
  }

  /** The role comes from the database on every call, so demoting an admin works at once. */
  async user(header: string | undefined): Promise<User | null> {
    const token = header?.match(/^Bearer (.+)$/i)?.[1];
    if (!token) return null;
    try {
      const { payload } = await jwtVerify(token, await this.key(), { algorithms: ["HS256"] });
      const [row] = await this.db.query<User & { v: number }>(`select ${USER}, u.session_version as v from krikbuzz.users u where u.id = $1`, [payload.sub]);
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
    if (typeof password !== "string" || !(await checkPassword(password.slice(0, 200), row!.password_hash))) throw new HttpError(400, "That isn't your current password.");
  }
  /** Logs out every other device. The caller gets a fresh token. */
  async changePassword(user: User, body: any) {
    const next = this.password(body?.password);
    await this.confirm(user, body?.current);
    return this.setPassword(user.id, next);
  }
  private async setPassword(id: string, password: string) {
    await this.db.query("update krikbuzz.users set password_hash = $2, session_version = session_version + 1 where id = $1", [id, await hashPassword(password)]);
    return this.issue(id);
  }

  /** Predictions and messages go with the account. The activity log keeps what was done, without the name. */
  async remove(user: User, body: any) {
    await this.confirm(user, body?.password);
    if (user.role === "owner") throw new HttpError(409, "The owner's account can't be deleted. Make someone else the owner first.");
    await this.db.query("update krikbuzz.audit set user_name = 'Deleted account' where user_id = $1", [user.id]);
    await this.db.query("delete from krikbuzz.users where id = $1", [user.id]);
  }

  /** There is no email service, so the owner makes a link and passes it on. It works once, for an hour. */
  async resetToken(id: string) {
    const [row] = await this.db.query("select password_hash, shared from krikbuzz.users where id = $1", [id]);
    if (!row) throw new HttpError(404, "There is no such account.");
    if (row.shared) throw new HttpError(403, "The shared test logins keep their published passwords.");
    return new SignJWT({ fp: fingerprint(row.password_hash) }).setProtectedHeader({ alg: "HS256" }).setSubject(id).setAudience("reset").setExpirationTime("1h").sign(await this.key());
  }
  async reset(body: any) {
    const password = this.password(body?.password);
    const claim = await jwtVerify(String(body?.token ?? ""), await this.key(), { algorithms: ["HS256"], audience: "reset" }).then((r) => r.payload, () => null);
    const [row] = claim ? await this.db.query("select password_hash from krikbuzz.users where id = $1", [claim.sub]) : [];
    if (!row || fingerprint(row.password_hash) !== claim!.fp) throw new HttpError(400, "That link has expired or was already used. Ask for a new one.");
    return this.setPassword(claim!.sub!, password);
  }
}
