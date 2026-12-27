/**
 * npm run dev: the whole app with nothing to install or sign up for.
 * Without DATABASE_URL it runs Postgres in-process, bowls a ball every 2.5 seconds and
 * creates the two test logins. With DATABASE_URL it uses that database instead.
 */
import { existsSync } from "node:fs";
import type { PGlite } from "@electric-sql/pglite";
import { createServer as createVite } from "vite";
import { hashPassword } from "../server/core/auth.ts";
import { openDb, poolUrl, type Db } from "../server/core/db.ts";
import { createServer } from "../server/index.ts";
import { openLocalDb } from "../server/core/local-db.ts";
import { CHANNEL, type Bus } from "../server/realtime/bus.ts";
import { chooseBus } from "../server/realtime/choose-bus.ts";
import { LiteBus } from "../server/realtime/lite-bus.ts";
import { TEST_LOGINS } from "../shared/test-logins.ts";

if (existsSync(".env")) process.loadEnvFile(".env");
const API = Number(process.env.API_PORT) || 8787;
const WEB = Number(process.env.PORT) || 5173;

let db: Db, bus: Bus, lite: PGlite | undefined;
if (poolUrl()) {
  db = openDb();
  bus = chooseBus(db);
} else {
  const local = await openLocalDb();
  db = local.db;
  lite = local.lite;
  bus = new LiteBus(local.lite, db);
  const owner = { email: "owner@krikbuzz.test", password: "owner-pass-2026" }; // on this computer only
  for (const [role, { email, password }] of Object.entries({ ...TEST_LOGINS, owner })) {
    await db.query(
      "insert into krikbuzz.users (email, name, password_hash, role, shared) values ($1, $2, $3, $4, $5)",
      [email, `Test ${role[0]!.toUpperCase()}${role.slice(1)}`, await hashPassword(password), role, role !== "owner"],
    );
  }
  await db.query(
    "insert into krikbuzz.config (key, value) values ('site_url', $1) on conflict (key) do update set value = excluded.value",
    [`http://localhost:${WEB}`],
  );
  for (let i = 0; i < 75; i++) await db.query("select krikbuzz.bowl('demo')"); // open mid-match, not on an empty board
  setInterval(() => void db.query("select krikbuzz.tick('demo')").catch(console.error), 250);
}

createServer({ db, bus }).server.listen(API);
if (lite) {
  // On Supabase the database makes these calls. See the migrations with "supabase" in their name.
  const [{ value: secret }] = (await db.query("select value from krikbuzz.config where key = 'hook_secret'")) as [
    { value: string },
  ];
  const call = (path: string, body: object = {}) =>
    fetch(`http://localhost:${API}/api/internal/${path}`, {
      method: "POST",
      headers: { "x-hook-secret": secret },
      body: JSON.stringify(body),
    }).catch(console.error);
  const check = async () => call("check", { at: (await db.query("select krikbuzz.start_check()::text as at"))[0]!.at });
  setInterval(() => void call("deliver"), 2000);
  setInterval(() => void check(), 60_000);
  setTimeout(() => void check(), 5000);
  await lite.listen(CHANNEL, (message) => {
    const { k, m, b } = JSON.parse(message);
    if (k === "ball" && b.isWicket) void call("wicket", { matchId: m, seq: b.seq });
  });
}
const vite = await createVite({
  server: {
    port: WEB,
    proxy: { "/api": `http://localhost:${API}`, "/ws": { target: `ws://localhost:${API}`, ws: true } },
  },
});
await vite.listen();
vite.printUrls();
