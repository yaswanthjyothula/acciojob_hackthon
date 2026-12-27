import { timingSafeEqual } from "node:crypto";
import type { Request } from "express";
import type { Db } from "./db.ts";
import { HttpError } from "./errors.ts";

/** What a request sent. Nothing in it can be trusted until it has been checked. */
export type Body = Record<string, unknown>;

/** Small readers for a request, so every route treats missing and odd input the same way. */
export const body = (req: Request): Body =>
  req.body && typeof req.body === "object" && !Array.isArray(req.body) ? req.body : {};
export const param = (req: Request, name = "id") => String(req.params[name]);
export const query = (req: Request, name: string) =>
  typeof req.query[name] === "string" ? (req.query[name] as string) : undefined;
export const bearer = (req: Request) => req.get("authorization");
/** Who is asking, for rate limits. Vercel writes x-real-ip itself, so a client can't choose it. */
export const clientIp = (req: Request) => req.get("x-real-ip") ?? req.get("x-forwarded-for")?.split(",")[0] ?? "local";

/** The address people see, such as https://krikbuzz.example. Behind Vercel the server itself is only spoken to over http. */
export const origin = (req: Request) =>
  `${req.get("x-forwarded-proto")?.split(",")[0] ?? req.protocol}://${req.get("host")}`;

/** Refuses anyone but our own database, which sends a secret only the two of them know. */
export async function fromDatabase(db: Db, req: Request) {
  const [row] = await db.query("select value from krikbuzz.config where key = 'hook_secret'");
  const given = Buffer.from(req.get("x-hook-secret") ?? "");
  const want = Buffer.from(row!.value);
  if (given.length !== want.length || !timingSafeEqual(given, want))
    throw new HttpError(404, "There is nothing at this address.");
}

export type Limit = (key: string, max: number, ms: number, message: string) => Promise<void>;
/** Counted in the database, so the limit holds whichever server instance answers. */
export const limiter =
  (db: Db): Limit =>
  async (key, max, ms, message) => {
    const [r] = await db.query("select krikbuzz.allow($1, $2, $3) as wait", [key, max, ms]);
    if (r!.wait > 0) throw new HttpError(429, message, { retryAfterMs: r!.wait });
  };
