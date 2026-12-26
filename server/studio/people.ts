import type { BlockedMessage, Person, StudioMessage } from "../../shared/studio.ts";
import type { Role, User } from "../../shared/types.ts";
import type { Auth } from "../core/auth.ts";
import type { Db } from "../core/db.ts";
import { HttpError } from "../core/errors.ts";
import type { Bus } from "../realtime/bus.ts";
import { audit } from "./access.ts";
import { whole } from "./input.ts";

export const mask = (email: string) => email.replace(/^(.).*(@.*)$/, "$1•••$2");
const HOUR = 60;
const WEEK = 7 * 24 * 60;

/** Accounts and chat. Admins see enough to moderate; only the owner sees addresses and changes roles. */
export class People {
  constructor(
    private db: Db,
    private bus: Bus,
    private auth: Auth,
  ) {}

  async list(user: User, search: string, page: number) {
    const owner = user.role === "owner";
    // An admin can't search by email: guessing letter by letter would reveal it.
    const rows = await this.db.query(
      `select u.id, u.name, u.email, u.role, u.shared, case when u.muted_until > now() then u.muted_until end as "mutedUntil", u.created_at as joined,
        (select count(*)::int from krikbuzz.predictions p where p.user_id = u.id) as predictions, (select count(*)::int from krikbuzz.chat c where c.user_id = u.id) as messages,
        (select count(*)::int from krikbuzz.match_scorers s where s.user_id = u.id) as scores, count(*) over ()::int as total
      from krikbuzz.users u where $1 = '' or position(lower($1) in lower(u.name)) > 0 or ($2 and position(lower($1) in u.email) > 0)
      order by array_position(array['owner', 'admin', 'fan'], u.role), u.created_at desc limit 30 offset $3`,
      [search.trim().slice(0, 60), owner, page * 30],
    );
    return {
      total: (rows[0]?.total as number) ?? 0,
      people: rows.map(({ total: _, ...p }) => ({ ...p, email: owner ? p.email : mask(p.email) }) as Person),
    };
  }

  private async target(id: string) {
    const [t] = await this.db.query("select id, name, role, shared from krikbuzz.users where id::text = $1", [id]);
    if (!t) throw new HttpError(404, "There is no such account.");
    return t as { id: string; name: string; role: Role; shared: boolean };
  }

  async setRole(user: User, id: string, role: unknown) {
    const t = await this.target(id);
    if (user.role !== "owner") throw new HttpError(403, "Only the owner can change roles.");
    if (t.id === user.id) throw new HttpError(409, "You can't change your own role, so there is always an owner.");
    if (role !== "fan" && role !== "admin" && role !== "owner")
      throw new HttpError(400, "The role is fan, admin or owner.");
    if (t.shared && role === "owner") throw new HttpError(409, "A shared test login can't be an owner.");
    await this.db.query("update krikbuzz.users set role = $2 where id = $1", [t.id, role]);
    await audit(
      this.db,
      user,
      "role",
      null,
      `Made ${t.name} ${role === "fan" ? "a fan" : role === "admin" ? "an admin" : "an owner"}`,
    );
    return { ok: true };
  }

  async mute(user: User, id: string, minutes: unknown) {
    const t = await this.target(id);
    const n = whole(minutes, 0, user.role === "owner" ? WEEK : HOUR, "Minutes");
    if (t.role !== "fan") throw new HttpError(409, "Admins and owners can't be muted.");
    if (t.shared && user.role !== "owner")
      throw new HttpError(409, "Many people share this test login, so only the owner can mute it.");
    const [r] = await this.db.query(
      "update krikbuzz.users set muted_until = case when $2 > 0 then now() + make_interval(mins => $2) end where id = $1 returning muted_until",
      [t.id, n],
    );
    await audit(
      this.db,
      user,
      "mute",
      null,
      n ? `Muted ${t.name} for ${n >= 1440 ? `${Math.round(n / 1440)} days` : `${n} minutes`}` : `Unmuted ${t.name}`,
    );
    return { mutedUntil: r!.muted_until };
  }

  async resetLink(user: User, id: string) {
    const t = await this.target(id);
    const token = await this.auth.resetToken(t.id);
    await audit(this.db, user, "reset", null, `Made a password link for ${t.name}`);
    return { path: `/reset-password#${token}` };
  }

  async chat(matchId: string | null): Promise<{ messages: StudioMessage[]; blocked: BlockedMessage[] }> {
    const [messages, blocked] = await Promise.all([
      this.db.query(
        `select c.id, c.user_id as "userId", c.user_name as name, c.text, c.created_at as at, c.hidden, c.match_id as "matchId", u.role,
        case when u.muted_until > now() then u.muted_until end as "mutedUntil"
        from krikbuzz.chat c join krikbuzz.users u on u.id = c.user_id where $1::text is null or c.match_id = $1 order by c.id desc limit 100`,
        [matchId],
      ),
      this.db.query(
        `select id, user_name as name, text, at, match_id as "matchId", caught_by as "caughtBy" from krikbuzz.chat_blocked where $1::text is null or match_id = $1 order by id desc limit 50`,
        [matchId],
      ),
    ]);
    return { messages: messages as StudioMessage[], blocked: blocked as BlockedMessage[] };
  }

  async hide(user: User, id: number, hidden: boolean) {
    const [m] = await this.db.query(
      "update krikbuzz.chat set hidden = $2 where id = $1 returning match_id, user_name",
      [whole(id, 1, Number.MAX_SAFE_INTEGER, "id"), hidden],
    );
    if (!m) throw new HttpError(404, "There is no such message.");
    if (hidden) await this.bus.publish({ k: "chat-hidden", m: m.match_id, id });
    await audit(this.db, user, "chat", m.match_id, `${hidden ? "Hid" : "Showed"} a message from ${m.user_name}`);
    return { ok: true };
  }
}
