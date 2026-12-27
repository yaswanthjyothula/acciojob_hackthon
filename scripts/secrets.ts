/**
 * npm run secrets -- postgres://krikbuzz_app.<project>@<pooler host>/postgres
 * Gives the live site on Vercel its secrets: a new database password, and the keys from your .env.
 * They go from this computer straight to Vercel. None is shown, and none is written to a file.
 * Leave the address out to send only the keys.
 */
import { spawnSync } from "node:child_process";
import { createHash, createHmac, pbkdf2Sync, randomBytes } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { createInterface } from "node:readline/promises";
import { parseEnv } from "node:util";
import { openDb } from "../server/core/db.ts";

/** What Postgres keeps instead of a password (RFC 5802). It can recognise the password with this, but not read it back. */
function scramble(password: string) {
  const salt = randomBytes(16);
  const key = pbkdf2Sync(password, salt, 4096, 32, "sha256");
  const hmac = (text: string) => createHmac("sha256", key).update(text).digest();
  const stored = createHash("sha256").update(hmac("Client Key")).digest("base64");
  return `SCRAM-SHA-256$4096:${salt.toString("base64")}$${stored}:${hmac("Server Key").toString("base64")}`;
}

function toVercel(name: string, value: string) {
  const add = `npx vercel env add ${name} --environment production --sensitive --force --yes`;
  const { status, stderr } = spawnSync(add, { shell: true, input: value, encoding: "utf8" });
  if (status !== 0)
    throw new Error(`Vercel didn't take ${name}. Are you logged in, and is this folder linked?\n${stderr}`);
  console.log(`  ${name} is on Vercel`);
}

async function canLogIn(address: string) {
  const db = openDb(address);
  try {
    await db.query("select last_seq from krikbuzz.matches limit 1");
  } finally {
    await db.close();
  }
}

/** Makes a password for the site's own database login, waits for you to set it, then checks that it works. */
async function databaseLogin(address: string) {
  const password = randomBytes(24).toString("base64url");
  const line = `alter role krikbuzz_app login password '${scramble(password)}';`;
  const copied = process.platform === "win32" && spawnSync("clip", { input: line }).status === 0;
  const project = new URL(address).username.split(".")[1];
  console.log(`\n1. Open https://supabase.com/dashboard/project/${project}/sql/new`);
  console.log(
    `2. Paste this line there and press Run${copied ? " (it is on your clipboard already)" : ""}:\n\n${line}\n`,
  );

  const at = (port: number) => Object.assign(new URL(address), { password, port: String(port) }).href;
  const prompt = createInterface({ input: process.stdin, output: process.stdout });
  for (let ready = false; !ready;) {
    await prompt.question("3. Come back here and press Enter. ");
    try {
      await canLogIn(at(6543));
      await canLogIn(at(5432));
      ready = true;
    } catch (err: any) {
      console.log(`The database said no: ${err.message}. Run the line in Supabase, then try again.`);
    }
  }
  prompt.close();
  console.log("The login works.");
  toVercel("DATABASE_URL", at(6543));
  toVercel("DATABASE_URL_SESSION", at(5432));
}

const address = process.argv[2];
if (address) await databaseLogin(address);

const read = (file: string) => (existsSync(file) ? parseEnv(readFileSync(file, "utf8")) : {});
const mine = read(".env");
for (const name of Object.keys(read(".env.example")))
  if (mine[name] && !name.startsWith("DATABASE_URL")) toVercel(name, mine[name]);
console.log("Done. Publish the site again so it picks them up: npx vercel --prod");
