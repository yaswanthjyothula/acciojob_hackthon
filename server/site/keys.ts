import { createHash, randomBytes } from "node:crypto";
import type { ApiKey } from "../../shared/site.ts";
import type { User } from "../../shared/types.ts";
import type { Db } from "../core/db.ts";
import { HttpError } from "../core/errors.ts";
import type { Body } from "../core/http.ts";
import { words } from "../core/input.ts";
import { audit } from "../studio/access.ts";

const hash = (key: string) => createHash("sha256").update(key).digest("hex");
export const looksLikeKey = (token: string) => token.startsWith("kb_");
const MOST = 10;

/** Finds whose key this is. The time it was last used is written at most once a minute. */
export async function keyOwner(db: Db, key: string): Promise<string | null> {
  const [k] = await db.query(
    "select id, user_id, used_at < now() - interval '1 minute' as old, used_at from krikbuzz.api_keys where hash = $1",
    [hash(key)],
  );
  if (k && (k.old || !k.used_at)) await db.query("update krikbuzz.api_keys set used_at = now() where id = $1", [k.id]);
  return k?.user_id ?? null;
}

/** Keys for other programs. A key is random and long, so a fast hash is enough: there is nothing to guess. */
export class Keys {
  constructor(private db: Db) {}
  list = async (user: User) =>
    (await this.db.query(
      `select id, name, start, created_at as "createdAt", used_at as "usedAt"
      from krikbuzz.api_keys where user_id = $1 order by created_at desc`,
      [user.id],
    )) as unknown as ApiKey[];

  async create(user: User, body: Body) {
    const name = words(body.name, 40, "what the key is for");
    const key = `kb_${randomBytes(24).toString("base64url")}`;
    const [row] = await this.db.query(
      `insert into krikbuzz.api_keys (user_id, name, start, hash) select $1, $2, $3, $4
      where (select count(*) from krikbuzz.api_keys where user_id = $1) < ${MOST} returning id`,
      [user.id, name, key.slice(0, 7), hash(key)],
    );
    if (!row) throw new HttpError(409, `You have ${MOST} keys. Revoke one you no longer use.`);
    await audit(this.db, user, "key", null, `Made an API key for ${name}`);
    return { id: row.id as string, key };
  }
  async revoke(user: User, id: string) {
    const [k] = await this.db.query(
      "delete from krikbuzz.api_keys where id::text = $1 and user_id = $2 returning name",
      [id, user.id],
    );
    if (!k) throw new HttpError(404, "There is no such key.");
    await audit(this.db, user, "key", null, `Revoked the API key for ${k.name}`);
    return { ok: true };
  }
}
