import pg from "pg";
import { SUPABASE_CA } from "./supabase-ca.ts";

// BIGINT columns hold sequence numbers far below 2^53, so plain numbers are safe.
pg.types.setTypeParser(20, Number);
pg.types.setTypeParser(1700, Number);

export interface Db {
  query<T = Record<string, any>>(text: string, params?: unknown[]): Promise<T[]>;
}

const env = (...names: string[]) => names.map((n) => process.env[n]).find(Boolean);

/** Short queries go through the transaction pooler when there is one. */
export const poolUrl = () => env("DATABASE_URL", "POSTGRES_URL");
/** LISTEN needs a session that stays ours, so it uses the session pooler. */
export const sessionUrl = () => env("DATABASE_URL_SESSION", "POSTGRES_URL_NON_POOLING", "DATABASE_URL", "POSTGRES_URL");

export function clientConfig(url: string): pg.ClientConfig {
  const local = /@(localhost|127\.0\.0\.1)[:/]/.test(url);
  // sslmode in the URL would override the ssl object below, so it is removed.
  const clean = url.replace(/([?&])sslmode=[^&]*&?/, "$1").replace(/[?&]$/, "");
  return { connectionString: clean, ssl: local ? false : { ca: SUPABASE_CA }, connectionTimeoutMillis: 8000 };
}

/** The database at this address, with a small pool of connections that every request shares. */
export function openDb(url = poolUrl()): Db & { close(): Promise<void> } {
  if (!url) throw new Error("DATABASE_URL is not set");
  // An instance waits 5 seconds after its last fan before it sleeps. By then its idle connections are closed.
  const pool = new pg.Pool({ ...clientConfig(url), max: 4, idleTimeoutMillis: 3000 });
  pool.on("error", (err) => console.error("idle database client failed:", err.message));
  return {
    query: async (text, params) => (await pool.query(text, params as any[])).rows as any,
    close: () => pool.end(),
  };
}
