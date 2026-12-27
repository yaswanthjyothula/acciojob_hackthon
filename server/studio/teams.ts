import { randomBytes } from "node:crypto";
import { SQUAD_LIMIT } from "../../shared/roster.ts";
import type { StudioTeam } from "../../shared/studio.ts";
import type { User } from "../../shared/types.ts";
import type { Db } from "../core/db.ts";
import { HttpError } from "../core/errors.ts";
import type { Limit } from "../core/http.ts";
import { audit, mayUse } from "./access.ts";
import { words } from "./input.ts";

const ROLES = ["bat", "wk", "ar", "bowl"];
const newId = (kind: string) => `${kind}-${randomBytes(5).toString("hex")}`;
/** Skill only matters when the simulator bowls a practice match. */
const SKILL: Record<string, [number, number]> = { bat: [72, 0], wk: [70, 0], ar: [62, 62], bowl: [28, 74] };

export class Teams {
  constructor(
    private db: Db,
    private limit: Limit,
  ) {}

  async list(user: User): Promise<StudioTeam[]> {
    return (await this.db.query(
      `select t.id, t.name, t.short, t.colour, t.built_in as "builtIn", ($1 = 'owner' or t.created_by = $2) as editable,
        (select count(*)::int from krikbuzz.matches m where m.mode = 'manual' and not m.practice and t.id in (m.home_team, m.away_team)) as matches,
        (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name, 'role', p.role, 'style', p.bowl_style, 'captain', false, 'keeper', p.role = 'wk',
          'matches', (select count(*) from krikbuzz.lineups l where l.player_id = p.id)) order by p.bat_order, p.id), '[]')
          from krikbuzz.players p where p.team_id = t.id and p.active) as players
      from krikbuzz.teams t where ${mayUse} order by t.built_in, t.created_at desc, t.name`,
      [user.role, user.id],
    )) as unknown as StudioTeam[];
  }

  private async own(user: User, id: string) {
    const [t] = await this.db.query(
      "select id, name, created_by, built_in from krikbuzz.teams where id = $1 and not retired",
      [id],
    );
    if (!t) throw new HttpError(404, "There is no such team.");
    if (user.role !== "owner" && t.created_by !== user.id)
      throw new HttpError(
        403,
        t.built_in
          ? "This team also plays in the always-live demo, so only the owner can change it."
          : "Only the person who made this team can change it.",
      );
    return t;
  }
  private fields(body: any) {
    const short = words(body.short, 4, "a short name").toUpperCase();
    if (!/^[A-Z0-9]{2,4}$/.test(short))
      throw new HttpError(400, "The short name is 2 to 4 letters or numbers, like HYM.");
    if (!/^#[0-9a-f]{6}$/i.test(body.colour)) throw new HttpError(400, "Choose a kit colour.");
    return [words(body.name, 40, "a team name"), short, body.colour.toLowerCase()];
  }

  async create(user: User, body: any) {
    await this.limit(
      `studio:team:${user.id}`,
      20,
      3_600_000,
      "That's 20 new teams in an hour. Take a break, then carry on.",
    );
    const id = newId("t");
    const fields = this.fields(body);
    await this.db.query(
      "insert into krikbuzz.teams (id, name, short, colour, created_by) values ($1, $2, $3, $4, $5)",
      [id, ...fields, user.id],
    );
    await audit(this.db, user, "team", null, `Created ${fields[0]}`);
    if (Array.isArray(body.players) && body.players.length) await this.addPlayers(user, id, body);
    return { id };
  }
  async edit(user: User, id: string, body: any) {
    await this.own(user, id);
    const fields = this.fields(body);
    await this.db.query("update krikbuzz.teams set name = $2, short = $3, colour = $4 where id = $1", [id, ...fields]);
    await audit(this.db, user, "team", null, `Changed ${fields[0]}`);
    return { ok: true };
  }
  /** Off the list for good. Scorecards of matches it has played keep its name, so it only goes completely if there are none. */
  async remove(user: User, id: string) {
    const team = await this.own(user, id);
    if (team.built_in) throw new HttpError(409, "The demo needs this team. You can rename it.");
    const [busy] = await this.db.query(
      "select title from krikbuzz.matches where $1 in (home_team, away_team) and phase <> 'finished' and not archived order by created_at limit 1",
      [id],
    );
    if (busy) throw new HttpError(409, `${team.name} is in ${busy.title}, which isn't over. Archive that match first.`);
    await this.db.query("select krikbuzz.drop_teams(array[$1])", [id]);
    await audit(this.db, user, "delete", null, `Deleted ${team.name}`);
    return { deleted: true };
  }

  async addPlayers(user: User, id: string, body: any) {
    const team = await this.own(user, id);
    const list = (Array.isArray(body.players) ? body.players : []).slice(0, SQUAD_LIMIT).map((p: any) => ({
      id: newId("p"),
      name: words(p?.name, 40, "every player's name"),
      role: ROLES.includes(p?.role) ? p.role : "bat",
      style: p?.style === "pace" || p?.style === "spin" ? p.style : null,
    }));
    if (!list.length) throw new HttpError(400, "Add at least one player.");
    const [{ n }] = (await this.db.query(
      "select count(*)::int as n from krikbuzz.players where team_id = $1 and active",
      [id],
    )) as [{ n: number }];
    if (n + list.length > SQUAD_LIMIT)
      throw new HttpError(400, `A squad can have ${SQUAD_LIMIT} players. This one has ${n}.`);
    await this.db.query(
      `insert into krikbuzz.players (id, team_id, name, role, bowl_style, bat_skill, bowl_skill, bat_order)
      select x.id, $1, x.name, x.role, x.style, x.bat, x.bowl, (select coalesce(max(bat_order), 0) from krikbuzz.players where team_id = $1) + x.n
      from unnest($2::text[], $3::text[], $4::text[], $5::text[], $6::int[], $7::int[]) with ordinality x (id, name, role, style, bat, bowl, n)`,
      [
        id,
        list.map((p: any) => p.id),
        list.map((p: any) => p.name),
        list.map((p: any) => p.role),
        list.map((p: any) => p.style),
        list.map((p: any) => SKILL[p.role]![0]),
        list.map((p: any) => SKILL[p.role]![1]),
      ],
    );
    await audit(
      this.db,
      user,
      "team",
      null,
      `Added ${list.length} player${list.length > 1 ? "s" : ""} to ${team.name}`,
    );
    return { added: list.length };
  }

  private async player(user: User, id: string) {
    const [p] = await this.db.query("select * from krikbuzz.players where id = $1 and active", [id]);
    if (!p) throw new HttpError(404, "There is no such player.");
    return { p, team: await this.own(user, p.team_id) };
  }
  async editPlayer(user: User, id: string, body: any) {
    const { p, team } = await this.player(user, id);
    const name = words(body.name ?? p.name, 40, "the player's name");
    const role = ROLES.includes(body.role) ? body.role : p.role;
    const style =
      body.style === undefined ? p.bowl_style : body.style === "pace" || body.style === "spin" ? body.style : null;
    await this.db.query("update krikbuzz.players set name = $2, role = $3, bowl_style = $4 where id = $1", [
      id,
      name,
      role,
      style,
    ]);
    await audit(
      this.db,
      user,
      "team",
      null,
      name === p.name ? `Changed ${name} in ${team.name}` : `Renamed ${p.name} to ${name} in ${team.name}`,
    );
    return { ok: true };
  }
  /** Players are retired, never deleted, so old scorecards keep their names. */
  async retirePlayer(user: User, id: string) {
    const { p, team } = await this.player(user, id);
    if (team.built_in) throw new HttpError(409, "The demo needs all eleven of these players. You can rename them.");
    const [busy] = await this.db.query(
      "select m.title from krikbuzz.lineups l join krikbuzz.matches m on m.id = l.match_id where l.player_id = $1 and m.phase in ('live', 'innings_over') and not m.archived limit 1",
      [id],
    );
    if (busy) throw new HttpError(409, `${p.name} is playing in ${busy.title} right now.`);
    await this.db.query(
      "delete from krikbuzz.lineups l using krikbuzz.matches m where m.id = l.match_id and m.phase = 'scheduled' and l.player_id = $1",
      [id],
    );
    await this.db.query("update krikbuzz.players set active = false, bat_order = null where id = $1", [id]);
    await audit(this.db, user, "team", null, `Removed ${p.name} from ${team.name}`);
    return { ok: true };
  }
  async order(user: User, id: string, body: any) {
    await this.own(user, id);
    const ids: string[] = Array.isArray(body.players) ? body.players.map(String) : [];
    const now = await this.db.query("select id from krikbuzz.players where team_id = $1 and active", [id]);
    if (ids.length !== now.length || now.some((p) => !ids.includes(p.id)))
      throw new HttpError(409, "The squad has changed. Reload and try again.");
    await this.db.query(
      "update krikbuzz.players p set bat_order = v.n from unnest($2::text[]) with ordinality v (id, n) where p.id = v.id and p.team_id = $1",
      [id, ids],
    );
    return { ok: true };
  }
}
