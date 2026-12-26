import { readFile, readdir } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import type { Db } from "../server/db.ts";

/** A real Postgres (compiled to WASM) with our real migrations. No mocks. */
export async function freshDb(seed = 0.42) {
  const lite = new PGlite();
  const dir = new URL("../db/migrations/", import.meta.url);
  for (const file of (await readdir(dir)).sort()) {
    if (file.includes("supabase")) continue; // needs pg_cron and pg_net
    await lite.exec(await readFile(new URL(file, dir), "utf8"));
  }
  await lite.query("select setseed($1)", [seed]);
  const db: Db = { query: async (text, params) => (await lite.query(text, params as any[])).rows as any };
  return { lite, db };
}

export const bowl = async (db: Db, n = 1) => {
  const out: any[] = [];
  for (let i = 0; i < n; i++) out.push((await db.query("select krikbuzz.bowl('demo') as b"))[0]!.b);
  return out;
};
