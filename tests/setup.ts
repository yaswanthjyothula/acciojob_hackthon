import { mkdir, writeFile } from "node:fs/promises";
import { openLocalDb } from "../server/core/local-db.ts";

export const TEMPLATE = "node_modules/.cache/krikbuzz-test-db.tar";

/** Runs once: applies every migration, and saves the result for each test to start from its own copy. */
export default async function () {
  const { lite } = await openLocalDb();
  await mkdir("node_modules/.cache", { recursive: true });
  await writeFile(TEMPLATE, Buffer.from(await (await lite.dumpDataDir("none")).arrayBuffer()));
  await lite.close();
}
