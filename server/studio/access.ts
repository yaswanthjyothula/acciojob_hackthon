import type { User } from "../../shared/types.ts";
import type { Db } from "../core/db.ts";
import { HttpError } from "../core/errors.ts";

/**
 * Who may do what, in one place.
 *   owner   everything
 *   admin   creates matches and teams, scores and manages their own, moderates chat, reads every page
 *   scorer  any account the owner of a match has added to it: scores that match and sees nothing else
 */
export interface Access {
  id: string;
  title: string;
  mode: string;
  practice: boolean;
  phase: string;
  score: boolean;
  manage: boolean;
}

export const mayScore =
  "(m.mode = 'manual' and ($1::text = 'owner' or m.created_by = $2 or exists (select 1 from krikbuzz.match_scorers s where s.match_id = m.id and s.user_id = $2)))";
export const mayManage =
  "(m.mode = 'manual' and ($1::text = 'owner' or (m.created_by = $2 and ($1 <> 'fan' or m.practice))))";

export async function matchAccess(db: Db, user: User, id: string, need: "view" | "score" | "manage"): Promise<Access> {
  const [m] = await db.query(
    `select m.id, m.title, m.mode, m.practice, m.phase, ${mayScore} as score, ${mayManage} as manage from krikbuzz.matches m where m.id = $3 and not m.archived`,
    [user.role, user.id, id],
  );
  if (!m || (user.role === "fan" && !m.score)) throw new HttpError(404, "There is no match with that id.");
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
