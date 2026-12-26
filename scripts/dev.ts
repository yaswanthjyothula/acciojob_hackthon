/**
 * npm run dev: the whole app with nothing to install or sign up for.
 * Without DATABASE_URL it runs Postgres in-process, bowls a ball every 2.5 seconds and
 * creates the two test logins. With DATABASE_URL it uses that database instead.
 */
import { existsSync } from "node:fs";
import { createServer as createVite } from "vite";
import { hashPassword } from "../server/core/auth.ts";
import { getDb, poolUrl, type Db } from "../server/core/db.ts";
import { createServer } from "../server/index.ts";
import { openLocalDb } from "../server/core/local-db.ts";
import type { Bus } from "../server/realtime/bus.ts";
import { chooseBus } from "../server/realtime/choose-bus.ts";
import { LiteBus } from "../server/realtime/lite-bus.ts";

if (existsSync(".env")) process.loadEnvFile(".env");
const API = Number(process.env.API_PORT) || 8787;
const WEB = Number(process.env.PORT) || 5173;

let db: Db, bus: Bus;
if (poolUrl()) {
  db = getDb();
  bus = chooseBus(db);
} else {
  const local = await openLocalDb();
  db = local.db;
  bus = new LiteBus(local.lite, db);
  for (const role of ["fan", "admin"]) {
    await db.query("insert into krikbuzz.users (email, name, password_hash, role) values ($1, $2, $3, $4)",
      [`${role}@krikbuzz.test`, role === "fan" ? "Test Fan" : "Test Admin", await hashPassword(`${role}-pass-2026`), role]);
  }
  for (let i = 0; i < 75; i++) await db.query("select krikbuzz.bowl('demo')"); // open mid-match, not on an empty board
  setInterval(() => void db.query("select krikbuzz.tick('demo')").catch(console.error), 250);
}

createServer({ db, bus }).server.listen(API);
const vite = await createVite({ server: { port: WEB, proxy: { "/api": `http://localhost:${API}`, "/ws": { target: `ws://localhost:${API}`, ws: true } } } });
await vite.listen();
vite.printUrls();
