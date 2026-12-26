import { randomBytes, scrypt as scryptCb, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { SignJWT, jwtVerify } from "jose";
import type { User } from "../../shared/types.ts";
import type { Db } from "./db.ts";
import { HttpError } from "./errors.ts";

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

  private async issue(user: User) {
    const token = await new SignJWT({ name: user.name, role: user.role })
      .setProtectedHeader({ alg: "HS256" }).setSubject(user.id).setIssuedAt().setExpirationTime("7d")
      .sign(await this.key());
    return { token, user };
  }

  async signup(body: any) {
    const email = typeof body?.email === "string" ? body.email.trim().toLowerCase() : "";
    const password = body?.password;
    const name = typeof body?.name === "string" ? body.name.trim() : "";
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 200) throw new HttpError(400, "Enter a valid email address.");
    if (typeof password !== "string" || password.length < 6 || password.length > 200) throw new HttpError(400, "Use a password of at least 6 characters.");
    if (!name || name.length > 40) throw new HttpError(400, "Enter a name of up to 40 characters.");
    // The role is never read from the request. Everyone who signs up is a fan.
    const [user] = await this.db.query<User>(
      `insert into krikbuzz.users (email, name, password_hash) values ($1, $2, $3)
       on conflict (email) do nothing returning id, email, name, role`,
      [email, name, await hashPassword(password)]);
    if (!user) throw new HttpError(409, "That email already has an account. Log in instead.");
    return this.issue(user);
  }

  async login(body: any) {
    const email = typeof body?.email === "string" ? body.email.trim().toLowerCase() : "";
    const password = typeof body?.password === "string" ? body.password.slice(0, 200) : "";
    if (!email || !password) throw new HttpError(400, "Enter your email and password.");
    const [row] = await this.db.query<User & { password_hash: string }>(
      "select id, email, name, role, password_hash from krikbuzz.users where email = $1", [email]);
    // Hash even when the email is unknown, so timing does not reveal who has an account.
    decoy ??= hashPassword("decoy");
    const ok = await checkPassword(password, row?.password_hash ?? (await decoy));
    if (!row || !ok) {
      const [r] = await this.db.query("select krikbuzz.allow($1, 10, 600000) as wait", [`login:${email}`]);
      if (r!.wait > 0) throw new HttpError(429, "Too many wrong passwords. Try again in a few minutes.");
      throw new HttpError(401, "That email and password don't match.");
    }
    const { password_hash: _, ...user } = row;
    return this.issue(user);
  }

  /** The role comes from the database on every call, so demoting an admin works at once. */
  async user(header: string | undefined): Promise<User | null> {
    const token = header?.match(/^Bearer (.+)$/i)?.[1];
    if (!token) return null;
    try {
      const { payload } = await jwtVerify(token, await this.key(), { algorithms: ["HS256"] });
      const [user] = await this.db.query<User>("select id, email, name, role from krikbuzz.users where id = $1", [payload.sub]);
      return user ?? null;
    } catch (err: any) {
      if (err?.code?.startsWith?.("ERR_J")) return null;
      throw err;
    }
  }

  async require(header: string | undefined, role?: "admin"): Promise<User> {
    const user = await this.user(header);
    if (!user) throw new HttpError(401, "Log in first.");
    if (role && user.role !== role) throw new HttpError(403, "Only an admin can do that.");
    return user;
  }
}
