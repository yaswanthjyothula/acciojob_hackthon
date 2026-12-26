import { readFile, readdir } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import type { Db } from "./db.ts";

/**
 * Postgres compiled to WASM, loaded with the real migrations. For tests and for coding offline.
 * Pass `copy`, made by dumpDataDir(), to start from a database that already exists.
 */
export async function openLocalDb(copy?: Blob) {
  const lite = new PGlite(copy ? { loadDataDir: copy } : {});
  if (!copy) {
    const dir = new URL("../../db/migrations/", import.meta.url);
    for (const file of (await readdir(dir)).sort()) {
      if (file.includes("supabase")) continue; // needs pg_cron and pg_net
      await lite.exec(await readFile(new URL(file, dir), "utf8"));
    }
  }
  const db: Db = { query: async (text, params) => (await lite.query(text, params as any[])).rows as any };
  return { lite, db };
}
