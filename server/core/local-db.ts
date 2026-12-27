import { readFile, readdir } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import type { Db } from "./db.ts";

const MIGRATIONS = new URL("../../db/migrations/", import.meta.url);
/** Runs every migration that needs nothing but Postgres. The "supabase" ones also need pg_cron and pg_net. */
export async function migrate(run: (sql: string) => Promise<unknown>) {
  for (const file of (await readdir(MIGRATIONS)).sort())
    if (!file.includes("supabase")) await run(await readFile(new URL(file, MIGRATIONS), "utf8"));
}

/**
 * Postgres compiled to WASM, loaded with the real migrations. For tests and for coding offline.
 * Pass `copy`, made by dumpDataDir(), to start from a database that already exists.
 */
export async function openLocalDb(copy?: Blob) {
  const lite = new PGlite(copy ? { loadDataDir: copy } : {});
  if (!copy) await migrate((sql) => lite.exec(sql));
  const db: Db = { query: async <T>(text: string, params?: unknown[]) => (await lite.query<T>(text, params)).rows };
  return { lite, db };
}
