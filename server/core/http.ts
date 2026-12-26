import type { Context } from "hono";
import type { Db } from "./db.ts";
import { HttpError } from "./errors.ts";

export async function readJson(c: Context): Promise<any> {
  try { return (await c.req.json()) ?? {}; } catch { throw new HttpError(400, "Send the request body as JSON."); }
}
export const param = (c: Context, name = "id") => c.req.param(name)!;
export const bearer = (c: Context) => c.req.header("authorization");
/** Who is asking, for rate limits. Vercel writes x-real-ip itself, so a client can't choose it. */
export const clientIp = (c: Context) => c.req.header("x-real-ip") ?? c.req.header("x-forwarded-for")?.split(",")[0] ?? "local";

export type Limit = (key: string, max: number, ms: number, message: string) => Promise<void>;
/** Counted in the database, so the limit holds whichever server instance answers. */
export const limiter = (db: Db): Limit => async (key, max, ms, message) => {
  const [r] = await db.query("select krikbuzz.allow($1, $2, $3) as wait", [key, max, ms]);
  if (r!.wait > 0) throw new HttpError(429, message, { retryAfterMs: r!.wait });
};
