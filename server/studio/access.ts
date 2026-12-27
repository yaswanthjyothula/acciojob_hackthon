import type { User } from "../../shared/types.ts";
import type { Db } from "../core/db.ts";
import { HttpError } from "../core/errors.ts";

/**
 * Who may do what, in one place.
 *   owner   everything
 *   admin   also reads every page, moderates chat, and decides which matches are on the public list.
 *           The test admin's password is published, so that one sees only what anybody could find
 *   anyone  makes teams and matches, and scores and manages their own. Others see them through the link
 *   scorer  whoever the creator of a match has added to it: scores that match and changes nothing else
 */
interface Access {
  id: string;
  title: string;
  mode: string;
  practice: boolean;
  phase: string;
  listing: string;
  score: boolean;
  manage: boolean;
}

export const mayScore = `(m.mode = 'manual' and ($1::text = 'owner' or m.created_by = $2
  or exists (select 1 from krikbuzz.match_scorers s where s.match_id = m.id and s.user_id = $2)))`;
export const mayManage = "(m.mode = 'manual' and ($1::text = 'owner' or m.created_by = $2))";

export const TEST_LOGINS = "(select id from krikbuzz.users where shared)";
const trusted =
  "($1::text = 'owner' or ($1::text = 'admin' and not (select shared from krikbuzz.users where id = $2)))";
/** What anybody could find: the demo, the public list and the matches waiting for it, and what the test logins made. */
const open = `(m.mode = 'auto' or m.listing <> 'link' or m.created_by in ${TEST_LOGINS})`;
export const OPEN_MATCHES = `(select m.id from krikbuzz.matches m where ${open})`;

/** Which matches somebody may look at in Studio. */
export const maySee = `(${mayScore} or ${trusted} or ($1::text = 'admin' and ${open}))`;
/**
 * Which teams somebody may see and pick: the four that are always here and their own. An admin has all of them.
 * What the test logins made is out of the way after two days, like their matches.
 */
export const mayUse = `(not t.retired and (${trusted} or t.built_in or (t.created_by = $2
  and (t.created_at > now() - interval '2 days' or not (select shared from krikbuzz.users where id = $2)))))`;

/** Somebody's name if they have shown it already, by chatting or by calling an over. Otherwise one letter of it. */
export const publicName = (u: string) =>
  `case when ${u}.shared or exists (select 1 from krikbuzz.predictions p where p.user_id = ${u}.id)
    or exists (select 1 from krikbuzz.chat c where c.user_id = ${u}.id)
    then ${u}.name else left(${u}.name, 1) || '•••' end`;
/** A name as the person asking may see it. */
export const nameFor = (u: string) =>
  `case when $1::text = 'fan' or ${trusted} or ${u}.id = $2 then ${u}.name else ${publicName(u)} end`;
/** The test admin: an admin by role, but really anybody. */
export const isGuest = (user: User) => user.role === "admin" && user.shared;

export async function matchAccess(db: Db, user: User, id: string, need: "view" | "score" | "manage"): Promise<Access> {
  const [m] = await db.query(
    `select m.id, m.title, m.mode, m.practice, m.phase, m.listing,
      ${mayScore} as score, ${mayManage} as manage, ${maySee} as see
    from krikbuzz.matches m where m.id = $3 and not m.archived`,
    [user.role, user.id, id],
  );
  if (!m?.see) throw new HttpError(404, "There is no match with that id.");
  if (m.mode === "auto") throw new HttpError(409, "The simulator scores this match. Create your own to score by hand.");
  if (need !== "view" && !m[need])
    throw new HttpError(
      403,
      need === "score"
        ? "You can watch this match, but you aren't one of its scorers."
        : "Only the person who created this match can change that.",
    );
  return m as Access;
}

export const audit = (db: Db, user: User, action: string, matchId: string | null, detail: string) =>
  db.query("insert into krikbuzz.audit (user_id, user_name, action, match_id, detail) values ($1, $2, $3, $4, $5)", [
    user.id,
    user.name,
    action,
    matchId,
    detail,
  ]);
