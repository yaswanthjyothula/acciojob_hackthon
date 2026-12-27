import { randomBytes, randomUUID } from "node:crypto";
import type { Desk } from "../../shared/desk.ts";
import type { DeskReply, ScoreReply, StudioMatch } from "../../shared/studio.ts";
import type { User } from "../../shared/types.ts";
import type { Db } from "../core/db.ts";
import { asRefusal, HttpError } from "../core/errors.ts";
import type { Limit } from "../core/http.ts";
import { teamSql, toBall } from "../fan/matches.ts";
import { audit, isGuest, matchAccess, mayManage, mayScore, maySee, mayUse, nameFor } from "./access.ts";
import { actions, detail, moment, whole, words } from "./input.ts";

const SIDE = 11;

/** Creating, preparing and scoring matches. */
/** A fifth of the innings is the usual limit. A small side needs a higher one, or it would run out of bowlers. */
const usualLimit = (overs: number, smallest: number) => Math.max(Math.ceil(overs / 5), Math.ceil(overs / smallest));

export class StudioMatches {
  constructor(
    private db: Db,
    private limit: Limit,
  ) {}

  async list(
    user: User,
    { archived = false, only }: { archived?: boolean; only?: "now" } = {},
  ): Promise<StudioMatch[]> {
    const rows = await this.db.query(
      `
      select m.id, m.title, m.venue, m.mode, m.practice, m.listing, m.archived, m.overs, m.phase, m.starts_at as "startsAt", m.created_at as "createdAt", m.result, m.innings, m.last_seq as seq,
        coalesce(${teamSql("h")}, ${teamSql("bt")}) as home, coalesce(${teamSql("a")}, ${teamSql("bw")}) as away, bt.short as batting,
        coalesce(i.runs, 0) as runs, coalesce(i.wickets, 0) as wickets, coalesce(i.legal_balls, 0) as "legalBalls", i.target, ${nameFor("u")} as "createdBy",
        (select coalesce(sum(p.fans), 0)::int from krikbuzz.presence p where p.match_id = m.id and p.at > now() - interval '30 seconds') as watching,
        jsonb_build_object('score', ${mayScore}, 'manage', ${mayManage}) as can
      from krikbuzz.matches m
      left join krikbuzz.teams h on h.id = m.home_team left join krikbuzz.teams a on a.id = m.away_team
      left join krikbuzz.innings i on i.match_id = m.id and i.fixture = m.fixture and i.innings = m.innings
      left join krikbuzz.teams bt on bt.id = i.batting_team left join krikbuzz.teams bw on bw.id = i.bowling_team
      left join krikbuzz.users u on u.id = m.created_by
      where m.archived = $3 and (not m.practice or $1 = 'owner' or m.created_by = $2) and ${maySee}
        and (not $4 or m.phase <> 'finished')
      order by m.mode = 'auto' desc, array_position(array['live', 'innings_over', 'scheduled', 'finished'], m.phase), coalesce(m.starts_at, m.created_at) desc
      limit 100`,
      [user.role, user.id, archived, only === "now"],
    );
    return rows as StudioMatch[];
  }

  private async sides(user: User, home: unknown, away: unknown) {
    if (home === away) throw new HttpError(400, "Choose two different teams.");
    const teams = await this.db.query(
      `select t.id, t.name, t.short, (select count(*)::int from krikbuzz.players p where p.team_id = t.id and p.active) as players
      from krikbuzz.teams t where t.id in ($3, $4) and ${mayUse}`,
      [user.role, user.id, home, away],
    );
    if (teams.length !== 2) throw new HttpError(400, "Choose both teams.");
    const thin = teams.find((t) => t.players < 2);
    if (thin) throw new HttpError(400, `${thin.name} needs at least 2 players first. Add them under Teams.`);
    return Object.fromEntries(teams.map((t) => [t.id, t]));
  }

  async create(user: User, body: any): Promise<{ id: string }> {
    const practice = body.practice === true;
    // An admin's match is public unless they say otherwise. With the shared login it's the other way round.
    const listed = user.role !== "fan" && !user.shared ? body.listed !== false : body.listed === true;
    const listing = !listed ? "link" : user.role === "fan" ? "asked" : "public";
    await this.limit(
      `studio:match:${user.id}`,
      20,
      3_600_000,
      "That's 20 new matches in an hour. Take a break, then carry on.",
    );
    const teams = await this.sides(user, body.home, body.away);
    const title = words(body.title ?? (practice ? "Practice match" : ""), 60, "a title");
    const venue = words(body.venue ?? "", 80, "the venue", true);
    const overs = whole(body.overs, 1, 50, "Overs");
    const smallest = Math.min(SIDE, ...Object.values(teams).map((t: any) => t.players));
    const limit =
      body.bowlerLimit == null ? usualLimit(overs, smallest) : whole(body.bowlerLimit, 1, 50, "Overs per bowler");
    const startsAt = moment(body.startsAt);
    const short = (t: any) => t.short.toLowerCase().replace(/[^a-z0-9]/g, "") || "team";
    const id = `${short(teams[body.home])}-${short(teams[body.away])}-${randomBytes(5).toString("hex")}`;
    await this.db.query(
      `insert into krikbuzz.matches (id, title, venue, overs, bowler_limit, mode, phase, practice, listing, home_team, away_team, starts_at, created_by)
      values ($1, $2, $3, $4, $5, 'manual', 'scheduled', $6, $7, $8, $9, $10, $11)`,
      [id, title, venue, overs, limit, practice, practice ? "link" : listing, body.home, body.away, startsAt, user.id],
    );
    // The first eleven names are a fair guess at the side. The scorer can change it until the first ball.
    await this.db.query(
      `insert into krikbuzz.lineups (match_id, team_id, player_id, position, keeper)
      select $1, team_id, id, n, role = 'wk' and row_number() over (partition by team_id, role order by n) = 1
      from (select p.*, row_number() over (partition by p.team_id order by p.bat_order, p.id)::int as n from krikbuzz.players p where p.active and p.team_id in ($2, $3)) x where n <= ${SIDE}`,
      [id, body.home, body.away],
    );
    await audit(this.db, user, "create", id, practice ? "Started a practice match" : `Created ${title}`);
    return { id };
  }

  /** One press from nothing to a match in play: sides picked, toss done, openers in. */
  async practice(user: User, body: any): Promise<{ id: string }> {
    const home = body.home ?? "hyd";
    const away = body.away ?? "mum";
    const { id } = await this.create(user, { practice: true, home, away, overs: body.overs ?? 5 });
    const desk = await this.read(id, 0);
    const bats = desk.squads[home]!;
    const bowler = desk.squads[away]!.find((p) => p.role === "bowl") ?? desk.squads[away]!.at(-1)!;
    const { reply } = await this.score(user, id, {
      actions: [
        { id: randomUUID(), after: 0, kind: "toss", winner: home, choice: "bat" },
        { id: randomUUID(), after: 0, kind: "start", striker: bats[0]!.id, nonStriker: bats[1]!.id, bowler: bowler.id },
      ],
    });
    if (reply.error) throw new HttpError(409, reply.error);
    return { id };
  }

  async edit(user: User, id: string, body: any) {
    const m = await matchAccess(this.db, user, id, "manage");
    const set: Record<string, unknown> = {};
    if (body.title !== undefined) set.title = words(body.title, 60, "a title");
    if (body.venue !== undefined) set.venue = words(body.venue, 80, "the venue", true);
    if (body.startsAt !== undefined) set.starts_at = moment(body.startsAt);
    if (body.bowlerLimit !== undefined) set.bowler_limit = whole(body.bowlerLimit, 1, 50, "Overs per bowler");
    if (body.overs !== undefined) {
      if (m.phase !== "scheduled")
        throw new HttpError(409, "The match has started. Use Rain in the match options to change the overs.");
      const overs = (set.overs = whole(body.overs, 1, 50, "Overs"));
      const [side] = await this.db.query(
        "select min(n)::int as smallest from (select count(*) as n from krikbuzz.lineups where match_id = $1 group by team_id) x",
        [id],
      );
      set.bowler_limit ??= usualLimit(overs, side?.smallest || SIDE);
    }
    if (body.archived !== undefined) set.archived = body.archived === true;
    const names = Object.keys(set);
    if (!names.length) throw new HttpError(400, "There is nothing to change.");
    await this.db.query(
      `update krikbuzz.matches set ${names.map((n, i) => `${n} = $${i + 2}`).join(", ")} where id = $1`,
      [id, ...Object.values(set)],
    );
    await this.db.query("select krikbuzz.changed($1)", [id]);
    await audit(
      this.db,
      user,
      set.archived ? "archive" : "edit",
      id,
      set.archived
        ? `Archived ${m.title}`
        : `Changed the ${names.map((n) => n.replace("_at", " time").replace("_", " ")).join(", ")}`,
    );
    return { ok: true };
  }

  /** The public list is on the home page, so a fan asks for a place there and an admin gives it. */
  async setListing(user: User, id: string, listed: unknown) {
    const m = await matchAccess(this.db, user, id, "view");
    if (m.practice) throw new HttpError(409, "A practice match is only for people with its link.");
    if (user.role === "fan" && !m.manage)
      throw new HttpError(403, "Only the person who created this match can change that.");
    if (isGuest(user) && !m.manage && listed !== true && m.listing === "public")
      throw new HttpError(403, "This is a shared test login. It can't take somebody's match off the page.");
    const listing = listed !== true ? "link" : user.role === "fan" ? "asked" : "public";
    // Asking again doesn't take down a match that is already up.
    const [now] = await this.db.query(
      "update krikbuzz.matches set listing = case when listing = 'public' and $2 = 'asked' then listing else $2 end where id = $1 returning listing",
      [id, listing],
    );
    const said = {
      asked: `Asked for a place on the public list for ${m.title}`,
      public: `Put ${m.title} on the public list`,
      link: `Took ${m.title} off the public list`,
    };
    await audit(this.db, user, "listing", id, said[listing]);
    return { listing: now!.listing as string };
  }

  async restore(user: User, id: string) {
    const [m] = await this.db.query(
      `update krikbuzz.matches m set archived = false where m.id = $3 and m.archived and ${mayManage} returning title`,
      [user.role, user.id, id],
    );
    if (!m) throw new HttpError(404, "There is no archived match with that id.");
    await audit(this.db, user, "restore", id, `Restored ${m.title}`);
    return { ok: true };
  }

  /** Everything in it goes, for good. It has to be archived first, so one wrong press can't do this. */
  async erase(user: User, id: string) {
    const [m] = await this.db.query(
      `select m.title from krikbuzz.matches m where m.id = $3 and m.archived and ${mayManage}`,
      [user.role, user.id, id],
    );
    if (!m) throw new HttpError(404, "There is no archived match with that id.");
    await this.db.query("select krikbuzz.erase_matches(array[$1])", [id]);
    await audit(this.db, user, "delete", null, `Deleted ${m.title} for good`);
    return { deleted: true };
  }

  /** Who plays, in batting order. Fixed once the first innings starts. */
  async lineup(user: User, id: string, body: any) {
    const m = await matchAccess(this.db, user, id, "score");
    if (m.phase !== "scheduled") throw new HttpError(409, "The match has started, so the sides are fixed.");
    const [row] = await this.db.query("select home_team, away_team from krikbuzz.matches where id = $1", [id]);
    if (body.team !== row!.home_team && body.team !== row!.away_team)
      throw new HttpError(400, "That team isn't playing.");
    const players: string[] = Array.isArray(body.players)
      ? body.players.filter((p: unknown) => typeof p === "string")
      : [];
    if (players.length < 2 || players.length > SIDE || new Set(players).size !== players.length)
      throw new HttpError(400, `Pick from 2 to ${SIDE} different players.`);
    const known = await this.db.query(
      "select id from krikbuzz.players where team_id = $1 and active and id = any($2)",
      [body.team, players],
    );
    if (known.length !== players.length) throw new HttpError(400, "Somebody on that list isn't in the squad.");
    // One statement, so a fan never sees half a side.
    await this.db.query(
      `with gone as (delete from krikbuzz.lineups where match_id = $1 and team_id = $2 and player_id <> all($3))
      insert into krikbuzz.lineups (match_id, team_id, player_id, position, captain, keeper)
      select $1, $2, p, n, p = $4, p = $5 from unnest($3::text[]) with ordinality v (p, n)
      on conflict (match_id, player_id) do update set position = excluded.position, captain = excluded.captain, keeper = excluded.keeper`,
      [id, body.team, players, String(body.captain ?? ""), String(body.keeper ?? "")],
    );
    await this.db.query("select krikbuzz.changed($1)", [id]);
    await audit(
      this.db,
      user,
      "lineup",
      id,
      `Picked ${players.length} players for ${(await this.db.query("select name from krikbuzz.teams where id = $1", [body.team]))[0]!.name}`,
    );
    return this.desk(user, id);
  }

  private read = async (id: string, recent = 12) =>
    (await this.db.query("select krikbuzz.desk_json($1, $2) as d", [id, recent]))[0]!.d as Desk;

  async desk(user: User, id: string): Promise<DeskReply> {
    const m = await matchAccess(this.db, user, id, "view");
    const [desk, [row], scorers] = await Promise.all([
      this.read(id, 400),
      this.db.query("select listing from krikbuzz.matches where id = $1", [id]),
      this.db.query(
        "select u.id, u.name from krikbuzz.match_scorers s join krikbuzz.users u on u.id = s.user_id where s.match_id = $1 order by s.added_at",
        [id],
      ),
    ]);
    return {
      desk,
      can: { score: m.score, manage: m.manage },
      listing: row!.listing,
      scorers: scorers as DeskReply["scorers"],
    };
  }

  /** Plays the presses in order and stops at the first one refused. Returns the desk as it now stands, either way. */
  async score(user: User, id: string, body: any): Promise<{ status: number; reply: ScoreReply }> {
    const list = actions(body);
    await matchAccess(this.db, user, id, "score");
    const done: string[] = [];
    for (const a of list) {
      try {
        await this.db.query("select krikbuzz.act($1, $2::jsonb, $3)", [id, JSON.stringify(a), user.id]);
        done.push(a.id);
      } catch (err) {
        const no = asRefusal(err);
        if (!no) throw err;
        return {
          status: no.status,
          reply: { desk: await this.read(id), done, error: no.message, code: String(no.extra.code ?? "invalid") },
        };
      }
    }
    return { status: 200, reply: { desk: await this.read(id), done } };
  }

  /** Lets the simulator bowl a few balls, so a new scorer has something to practise on. */
  async bowl(user: User, id: string, body: any): Promise<ScoreReply> {
    const m = await matchAccess(this.db, user, id, "score");
    if (!m.practice) throw new HttpError(409, "Only a practice match can be bowled by the simulator.");
    const n = whole(body.balls ?? 1, 1, 12, "Balls");
    for (let i = 0; i < n; i++) {
      const [now] = await this.db.query("select phase from krikbuzz.matches where id = $1", [id]);
      if (now!.phase !== "live") break;
      await this.db.query("select krikbuzz.bowl($1)", [id]);
    }
    return { desk: await this.read(id), done: [] };
  }

  async editBall(user: User, id: string, seq: number, body: any) {
    await matchAccess(this.db, user, id, "score");
    const change = detail(body);
    if (!Object.keys(change).length) throw new HttpError(400, "There is nothing to change.");
    const [r] = await this.db.query("select krikbuzz.edit_ball($1, $2, $3::jsonb) as b", [
      id,
      whole(seq, 1, Number.MAX_SAFE_INTEGER, "seq"),
      JSON.stringify(change),
    ]);
    return { ball: r!.b };
  }

  async addScorer(user: User, id: string, body: any) {
    const m = await matchAccess(this.db, user, id, "manage");
    const email = String(body.email ?? "")
      .trim()
      .toLowerCase();
    const [who] = await this.db.query("select id, name from krikbuzz.users where email = $1", [email]);
    if (!who) throw new HttpError(404, "Nobody has signed up with that email. Ask them to create an account first.");
    await this.db.query(
      "insert into krikbuzz.match_scorers (match_id, user_id) values ($1, $2) on conflict do nothing",
      [id, who.id],
    );
    await audit(this.db, user, "scorer", id, `Made ${who.name} a scorer of ${m.title}`);
    return this.desk(user, id);
  }
  async removeScorer(user: User, id: string, scorer: string) {
    const m = await matchAccess(this.db, user, id, "manage");
    const [who] = await this.db.query(
      "delete from krikbuzz.match_scorers s using krikbuzz.users u where u.id = s.user_id and s.match_id = $1 and s.user_id::text = $2 returning u.name",
      [id, scorer],
    );
    if (who) await audit(this.db, user, "scorer", id, `${who.name} no longer scores ${m.title}`);
    return this.desk(user, id);
  }

  /** Every ball that stands, for a spreadsheet or another program. */
  async export(user: User, id: string, format: string) {
    await matchAccess(this.db, user, id, "view");
    const rows = (
      await this.db.query(
        "select krikbuzz.ball_json(b) as b from krikbuzz.balls b where match_id = $1 and kind = 'ball' and not undone order by seq",
        [id],
      )
    ).map((r) => toBall(r.b));
    if (format === "json")
      return JSON.stringify({ match: await this.read(id, 0).then(({ balls: _, ...d }) => d), balls: rows }, null, 2);
    const cells = rows.map((b) => [
      b.seq,
      b.innings,
      b.overText,
      b.batting,
      b.batter.name,
      b.nonStriker.name,
      b.bowler.name,
      b.runsBat,
      b.extras,
      b.extraType,
      b.wicketKind,
      b.out?.name,
      b.fielder,
      `${b.score.runs}/${b.score.wickets}`,
      b.length,
      b.speed,
      b.shot.angle,
      b.shot.distance,
      b.commentary,
      b.bowledAt,
    ]);
    const head = [
      "seq",
      "innings",
      "over",
      "batting",
      "batter",
      "non_striker",
      "bowler",
      "runs_bat",
      "extras",
      "extra_type",
      "wicket",
      "out",
      "fielder",
      "score",
      "length",
      "speed_kph",
      "angle",
      "distance_m",
      "commentary",
      "bowled_at",
    ];
    // A cell that starts with = + - or @ would run as a formula in a spreadsheet, so it gets a leading quote.
    const cell = (v: unknown) => {
      const t = v == null ? "" : String(v);
      return `"${(/^[=+@-]/.test(t) && Number.isNaN(Number(t)) ? `'${t}` : t).replace(/"/g, '""')}"`;
    };
    return [head, ...cells].map((r) => r.map(cell).join(",")).join("\r\n");
  }
}
