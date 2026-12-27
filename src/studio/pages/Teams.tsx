import { useMemo, useState, type FormEvent } from "react";
import { parseRoster, SQUAD_LIMIT, type NewPlayer } from "../../../shared/roster.ts";
import type { StudioPlayer, StudioTeam } from "../../../shared/studio.ts";
import { api, type ApiError } from "../../lib/api.ts";
import { toast, useLoad } from "../../lib/hooks.ts";
import { go, Link } from "../../lib/nav.tsx";
import { Bones, Crest, inKit, plural } from "../../ui/bits.tsx";
import { Icon } from "../../ui/icons.tsx";
import { Sheet } from "../../ui/Sheet.tsx";
import { ROLE } from "../desk/Setup.tsx";
import { PageHead, Trouble } from "./Overview.tsx";

const COLOURS = [
  "#ff8a3d",
  "#4aa8ff",
  "#ffd23f",
  "#b98cff",
  "#3ddc97",
  "#ff6b6b",
  "#22c3d6",
  "#f28ac2",
  "#9be15d",
  "#2f5bea",
  "#8b1e3f",
  "#0f7a5a",
];
const say = (e: unknown) => toast((e as ApiError).message, "bad");

/** Turns a pasted team sheet into players while you type. */
function Roster({ text, onText, list }: { text: string; onText(t: string): void; list: NewPlayer[] }) {
  return (
    <div className="roster">
      <label className="field">
        Paste the team list
        <textarea
          rows={8}
          value={text}
          onChange={(e) => onText(e.target.value)}
          placeholder={
            "1. Rohan Das (c)\n2. Imran Sheikh, wk\n3. Vikram Nair, all-rounder, spin\n4. Kabir Anand, bowler, pace"
          }
        />
        <small>One player a line. Numbers, roles and brackets are fine, so you can copy it straight from a chat.</small>
      </label>
      <div className="roster-seen" aria-live="polite">
        <p className="label">
          {list.length ? `${plural(list.length, "player")} found` : "Players appear here as you type"}
        </p>
        <ol>
          {list.map((p) => (
            <li key={p.name}>
              {p.name}
              <small>
                {ROLE[p.role]}
                {p.style ? `, ${p.style}` : ""}
              </small>
            </li>
          ))}
        </ol>
      </div>
    </div>
  );
}

/** A colour none of these teams wears, so two new sides never start out in the same kit. */
const freeColour = (taken: string[]) =>
  [...COLOURS.slice(4), ...COLOURS].find((c) => !taken.includes(c)) ?? COLOURS[4]!;

function TeamForm({ team, taken = [], onDone }: { team?: StudioTeam; taken?: string[]; onDone(id: string): void }) {
  const [name, setName] = useState(team?.name ?? "");
  const [short, setShort] = useState(team?.short ?? "");
  const [picked, setColour] = useState(team?.colour);
  const colour = picked ?? freeColour(taken);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [touched, setTouched] = useState(!!team);
  const list = useMemo(() => parseRoster(text), [text]);
  const guess = (n: string) => {
    const w = n.trim().split(/\s+/).filter(Boolean);
    return (w.length > 1 ? w.map((x) => x[0]).join("") : n.trim())
      .replace(/[^a-z0-9]/gi, "")
      .slice(0, 3)
      .toUpperCase();
  };
  async function save(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      if (team) {
        await api("PATCH", `/studio/teams/${team.id}`, { name, short, colour });
        toast("Team saved.", "good");
        onDone(team.id);
      } else {
        const { id } = await api<{ id: string }>("POST", "/studio/teams", { name, short, colour, players: list });
        toast(`${name} is ready.`, "good");
        onDone(id);
      }
    } catch (err) {
      say(err);
      setBusy(false);
    }
  }
  return (
    <form className="stack" onSubmit={save} style={inKit(colour)}>
      <div className="team-face">
        <Crest team={{ short: short || "ABC", colour }} size="large" />
        <div>
          <strong>{name || "Your team"}</strong>
          <p className="hint">Fans see these colours whenever this team bats.</p>
        </div>
      </div>
      <div className="two-fields">
        <label className="field">
          Team name
          <input
            required
            maxLength={40}
            value={name}
            onChange={(e) => {
              setName(e.target.value);
              if (!touched) setShort(guess(e.target.value));
            }}
          />
        </label>
        <label className="field">
          Short name
          <input
            required
            maxLength={4}
            value={short}
            onChange={(e) => {
              setTouched(true);
              setShort(e.target.value.toUpperCase());
            }}
          />
          <small>2 to 4 letters, for the scoreboard.</small>
        </label>
      </div>
      <fieldset className="choose">
        <legend>Kit colour</legend>
        <div className="colours">
          {COLOURS.map((c) => (
            <button
              key={c}
              type="button"
              style={{ background: c }}
              aria-label={`Colour ${c}`}
              aria-pressed={colour === c}
              onClick={() => setColour(c)}
            />
          ))}
          <label className="any-colour" title="Any colour">
            <span className="sr">Any other colour</span>
            <input type="color" value={colour} onChange={(e) => setColour(e.target.value)} />
          </label>
        </div>
      </fieldset>
      {!team && <Roster text={text} onText={setText} list={list} />}
      <button className="btn primary big" disabled={busy || !name.trim()}>
        {busy
          ? "Saving"
          : team
            ? "Save the team"
            : list.length
              ? `Create with ${plural(list.length, "player")}`
              : "Create the team"}
      </button>
    </form>
  );
}

/** Where a new team leads: to its page, or back to the match it was made for. */
function after(team: string) {
  const from = new URLSearchParams(location.search);
  if (from.get("for") !== "match") return `/studio/teams/${team}`;
  const home = from.get("home");
  return `/studio/matches/new?${new URLSearchParams(home ? { home, away: team } : { home: team })}`;
}

export default function Teams({ id }: { id?: string }) {
  const { data, error, reload } = useLoad<{ teams: StudioTeam[] }>("/studio/teams");
  if (error && !data) return <Trouble message={error.message} again={reload} />;
  if (id === "new")
    return (
      <>
        <PageHead title="New team" about="A name, a colour and a list of players. It takes about a minute." />
        <TeamForm taken={data?.teams.map((t) => t.colour)} onDone={(x) => void go(after(x))} />
      </>
    );
  if (!data) return <Bones n={7} />;
  const team = data.teams.find((t) => t.id === id);
  if (id)
    return team ? (
      <Team key={team.id} team={team} reload={reload} />
    ) : (
      <section className="empty-page">
        <h1>That team isn't here</h1>
        <Link className="btn primary" href="/studio/teams">
          All teams
        </Link>
      </section>
    );
  return (
    <>
      <PageHead title="Teams">
        <Link className="btn primary" href="/studio/teams/new">
          <Icon name="plus" />
          New team
        </Link>
      </PageHead>
      <ul className="team-grid">
        {data.teams.map((t) => (
          <li key={t.id}>
            <Link className="tile team" style={inKit(t.colour)} href={`/studio/teams/${t.id}`}>
              <Crest team={t} size="large" />
              <strong>{t.name}</strong>
              <small>
                {plural(t.players.length, "player")}
                {t.builtIn ? ", plays in the demo" : `, ${plural(t.matches, "match", "matches")}`}
              </small>
            </Link>
          </li>
        ))}
      </ul>
    </>
  );
}

function Team({ team, reload }: { team: StudioTeam; reload(): void }) {
  const [open, setOpen] = useState<"edit" | "add" | "delete" | StudioPlayer | null>(null);
  const [text, setText] = useState("");
  const list = useMemo(() => parseRoster(text), [text]);
  const run = async (what: () => Promise<unknown>, said: string) => {
    try {
      await what();
      toast(said, "good");
      setOpen(null);
      setText("");
      reload();
    } catch (e) {
      say(e);
    }
  };
  const move = (i: number, by: number) => {
    const ids = team.players.map((p) => p.id);
    const j = i + by;
    [ids[i], ids[j]] = [ids[j]!, ids[i]!];
    void run(() => api("PUT", `/studio/teams/${team.id}/order`, { players: ids }), "Batting order saved.");
  };
  const remove = async () => {
    try {
      await api("DELETE", `/studio/teams/${team.id}`);
      toast(`${team.name} is deleted.`, "good");
      await go("/studio/teams");
    } catch (e) {
      say(e);
    }
  };
  const player = open && typeof open === "object" ? open : null;
  return (
    <div style={inKit(team.colour)}>
      <header className="team-head">
        <Crest team={team} size="large" />
        <div>
          <h1>{team.name}</h1>
          <p>
            {team.short}, {plural(team.players.length, "player")}
          </p>
        </div>
        {team.editable && (
          <div className="row">
            <button type="button" className="btn" onClick={() => setOpen("edit")}>
              <Icon name="pencil" />
              Edit
            </button>
            <button
              type="button"
              className="btn"
              disabled={team.players.length >= SQUAD_LIMIT}
              onClick={() => setOpen("add")}
            >
              <Icon name="plus" />
              Add players
            </button>
            {!team.builtIn && (
              <button type="button" className="btn danger" onClick={() => setOpen("delete")}>
                <Icon name="trash" />
                Delete
              </button>
            )}
          </div>
        )}
      </header>
      {!team.editable && (
        <p className="note">
          {team.builtIn
            ? "This team also plays in the always-live demo, so only the owner can change it."
            : "Only the person who made this team can change it."}
        </p>
      )}
      {team.players.length ? (
        <ol className="squad">
          {team.players.map((p, i) => (
            <li key={p.id}>
              <span className="num pos">{i + 1}</span>
              <span className="who">
                {p.name}
                <small>
                  {ROLE[p.role]}
                  {p.style ? `, ${p.style}` : ""}
                </small>
              </span>
              <span className="hint num">{plural(p.matches, "match", "matches")}</span>
              {team.editable && (
                <>
                  <span className="arrows">
                    <button type="button" aria-label={`Move ${p.name} up`} disabled={!i} onClick={() => move(i, -1)}>
                      <Icon name="down" />
                    </button>
                    <button
                      type="button"
                      aria-label={`Move ${p.name} down`}
                      disabled={i === team.players.length - 1}
                      onClick={() => move(i, 1)}
                    >
                      <Icon name="down" />
                    </button>
                  </span>
                  <button type="button" className="icon-btn" aria-label={`Edit ${p.name}`} onClick={() => setOpen(p)}>
                    <Icon name="pencil" />
                  </button>
                </>
              )}
            </li>
          ))}
        </ol>
      ) : (
        <p className="empty">No players yet. Paste your team list to add them all at once.</p>
      )}
      {open === "edit" && (
        <Sheet title="Edit team" onClose={() => setOpen(null)}>
          <TeamForm
            team={team}
            onDone={() => {
              setOpen(null);
              reload();
            }}
          />
        </Sheet>
      )}
      {open === "delete" && (
        <Sheet title={`Delete ${team.name}?`} onClose={() => setOpen(null)}>
          <p>
            {team.players.length
              ? `The team and its ${plural(team.players.length, "player")} leave`
              : "The team leaves"}{" "}
            your list, and this can't be undone.
            {team.matches > 0 && " Scorecards of matches it has played keep its name."}
          </p>
          <div className="sheet-foot">
            <button type="button" className="btn quiet" onClick={() => setOpen(null)}>
              Keep it
            </button>
            <button type="button" className="btn danger" onClick={() => void remove()}>
              Delete the team
            </button>
          </div>
        </Sheet>
      )}
      {open === "add" && (
        <Sheet title="Add players" wide onClose={() => setOpen(null)}>
          <Roster text={text} onText={setText} list={list} />
          <button
            type="button"
            className="btn primary big"
            disabled={!list.length}
            onClick={() =>
              void run(
                () => api("POST", `/studio/teams/${team.id}/players`, { players: list }),
                `${plural(list.length, "player")} added.`,
              )
            }
          >
            Add {plural(list.length, "player")}
          </button>
        </Sheet>
      )}
      {player && (
        <Sheet title={player.name} onClose={() => setOpen(null)}>
          <form
            className="stack"
            onSubmit={(e) => {
              e.preventDefault();
              const f = new FormData(e.currentTarget);
              void run(
                () =>
                  api("PATCH", `/studio/players/${player.id}`, {
                    name: f.get("name"),
                    role: f.get("role"),
                    style: f.get("style") || null,
                  }),
                "Player saved.",
              );
            }}
          >
            <label className="field">
              Name
              <input name="name" required maxLength={40} defaultValue={player.name} />
            </label>
            <div className="two-fields">
              <label className="field">
                Role
                <select name="role" defaultValue={player.role}>
                  {Object.entries(ROLE).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </select>
              </label>
              <label className="field">
                Bowls
                <select name="style" defaultValue={player.style ?? ""}>
                  <option value="">Doesn't bowl</option>
                  <option value="pace">Pace</option>
                  <option value="spin">Spin</option>
                </select>
              </label>
            </div>
            <div className="sheet-foot">
              {!team.builtIn && (
                <button
                  type="button"
                  className="btn danger"
                  onClick={() =>
                    void run(
                      () => api("DELETE", `/studio/players/${player.id}`),
                      `${player.name} has left the squad. Old scorecards keep the name.`,
                    )
                  }
                >
                  Remove from squad
                </button>
              )}
              <button className="btn primary">Save</button>
            </div>
          </form>
        </Sheet>
      )}
    </div>
  );
}
