import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { mkdir, rename, rm, writeFile } from "node:fs/promises";
import { openLocalDb } from "../server/core/local-db.ts";

const DIR = "node_modules/.cache";
const hash = createHash("sha256");
for (const f of readdirSync("db/migrations").sort()) hash.update(readFileSync(`db/migrations/${f}`));
/** A database with every migration applied. Its name changes when a migration does. */
export const TEMPLATE = `${DIR}/krikbuzz-test-${hash.digest("hex").slice(0, 12)}.tar`;

/** Applies the migrations once and saves the result, so each test starts from its own copy in milliseconds. */
export default async function () {
  if (existsSync(TEMPLATE)) return;
  const { lite } = await openLocalDb();
  await mkdir(DIR, { recursive: true });
  // Written under another name first, so two runs side by side never read half a file.
  const part = `${TEMPLATE}.${process.pid}`;
  await writeFile(part, Buffer.from(await (await lite.dumpDataDir("none")).arrayBuffer()));
  await rename(part, TEMPLATE).catch(async (err) => {
    if (!existsSync(TEMPLATE)) throw err;
    await rm(part); // another run finished first, and Windows won't replace a file that is open
  });
  await lite.close();
}
