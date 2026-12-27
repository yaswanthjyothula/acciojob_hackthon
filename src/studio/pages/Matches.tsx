import { useState, type FormEvent } from "react";
import type { StudioMatch, StudioTeam } from "../../../shared/studio.ts";
import { api, refreshSession, type ApiError } from "../../lib/api.ts";
import { toast, useLoad, useSession } from "../../lib/hooks.ts";
import { go, Link } from "../../lib/nav.tsx";
import { share } from "../../lib/share.ts";
import { Bones, Crest, inKit, plural } from "../../ui/bits.tsx";
import { Icon } from "../../ui/icons.tsx";
import { Menu } from "../../ui/Menu.tsx";
import { Sheet } from "../../ui/Sheet.tsx";
import { startPractice } from "../practice.ts";
import { MatchRow, PageHead, Trouble } from "./Overview.tsx";

export function Matches({ making }: { making: boolean }) {
  const s = useSession()!;
  const [archived, setArchived] = useState(false);
  const [erasing, setErasing] = useState<StudioMatch | null>(null);
  const { data, error, reload } = useLoad<{ matches: StudioMatch[] }>(
    `/studio/matches${archived ? "?archived=1" : ""}`,
    8000,
  );
  const admin = s.user.role !== "fan";
  if (making) return <NewMatch admin={admin} show={admin && !s.user.shared} />;
  const act = async (run: () => Promise<unknown>, said: string) => {
    try {
      await run();
      toast(said, "good");
      void reload();
    } catch (e) {
      toast((e as ApiError).message, "bad");
    }
  };
  const setListed = (m: StudioMatch, listed: boolean, said: string) =>
    void act(() => api("POST", `/studio/matches/${m.id}/listing`, { listed }), said);
  /** Matches whose creators would like to be on the public list. Only an admin can say yes. */
  const waiting = (m: StudioMatch) => admin && !archived && m.listing === "asked";
  const rest = data?.matches.filter((m) => !waiting(m)) ?? [];
  const groups: [string, StudioMatch[]][] = [
    ["Asking for a place on the Matches page", data?.matches.filter(waiting) ?? []],
    ["On now", rest.filter((m) => m.phase === "live" || m.phase === "innings_over" || m.phase === "match_over")],
    ["Coming up", rest.filter((m) => m.phase === "scheduled")],
    ["Finished", rest.filter((m) => m.phase === "finished")],
  ];
  return (
    <>
      <PageHead title="Matches">
        <div className="switch" role="group" aria-label="Which matches">
          <button type="button" aria-pressed={!archived} onClick={() => setArchived(false)}>
            Current
          </button>
          <button type="button" aria-pressed={archived} onClick={() => setArchived(true)}>
            Archived
          </button>
        </div>
        <Link className="btn primary" href="/studio/matches/new">
          <Icon name="plus" />
          New match
        </Link>
      </PageHead>
      {error && !data ? (
        <Trouble message={error.message} again={reload} />
      ) : !data ? (
        <Bones n={8} />
      ) : !data.matches.length ? (
        <p className="empty">
          {archived
            ? "Nothing is archived."
            : "No matches yet. Create one, or start a practice match to learn the desk."}
        </p>
      ) : (
        groups.map(
          ([name, list]) =>
            !!list.length && (
              <section key={name}>
                <h2>{archived ? "Archived" : name}</h2>
                <ul className="match-list">
                  {list.map((m) => (
                    <MatchRow
                      key={m.id}
                      m={m}
                      foot={
                        waiting(m) && (
                          <>
                            <button
                              type="button"
                              className="btn primary small"
                              onClick={() => setListed(m, true, `${m.title} is on the Matches page.`)}
                            >
                              Put it on the page
                            </button>
                            <button
                              type="button"
                              className="btn quiet small"
                              onClick={() => setListed(m, false, `${m.title} stays with people who have the link.`)}
                            >
                              Not now
                            </button>
                          </>
                        )
                      }
                      actions={
                        m.mode !== "manual" ? null : archived ? (
                          m.can.manage && (
                            <>
                              <button
                                type="button"
                                className="btn quiet small"
                                onClick={() =>
                                  void act(() => api("POST", `/studio/matches/${m.id}/restore`), `${m.title} is back.`)
                                }
                              >
                                Restore
                              </button>
                              <button
                                type="button"
                                className="icon-btn"
                                aria-label={`Delete ${m.title} for good`}
                                onClick={() => setErasing(m)}
                              >
                                <Icon name="trash" />
                              </button>
                            </>
                          )
                        ) : (
                          <Menu label={`More for ${m.title}`} className="icon-btn" button={<Icon name="more" />}>
                            <Link href={`/match/${m.id}`}>
                              <Icon name="eye" />
                              See the fan page
                            </Link>
                            <button
                              type="button"
                              onClick={() => void share(m.title, `${location.origin}/match/${m.id}`)}
                            >
                              <Icon name="share" />
                              Share
                            </button>
                            {admin && !m.practice && !waiting(m) && (
                              <button
                                type="button"
                                onClick={() =>
                                  m.listing === "public"
                                    ? setListed(m, false, `${m.title} is off the Matches page.`)
                                    : setListed(m, true, `${m.title} is on the Matches page.`)
                                }
                              >
                                <Icon name={m.listing === "public" ? "close" : "live"} />
                                {m.listing === "public" ? "Take it off the Matches page" : "Put it on the Matches page"}
                              </button>
                            )}
                            {m.can.manage && m.phase !== "live" && (
                              <button
                                type="button"
                                onClick={() =>
                                  void act(
                                    () => api("PATCH", `/studio/matches/${m.id}`, { archived: true }),
                                    `${m.title} is archived.`,
                                  )
                                }
                              >
                                <Icon name="archive" />
                                Archive
                              </button>
                            )}
                          </Menu>
                        )
                      }
                    />
                  ))}
                </ul>
              </section>
            ),
        )
      )}
      {erasing && (
        <Sheet title={`Delete ${erasing.title}?`} onClose={() => setErasing(null)}>
          <p>
            The scorecard, every ball, the messages and the calls all go, for good. If you may want the scores later,
            restore the match and save them as a spreadsheet first.
          </p>
          <div className="sheet-foot">
            <button type="button" className="btn quiet" onClick={() => setErasing(null)}>
              Keep it
            </button>
            <button
              type="button"
              className="btn danger"
              onClick={() => {
                setErasing(null);
                void act(() => api("DELETE", `/studio/matches/${erasing.id}`), `${erasing.title} is deleted.`);
              }}
            >
              Delete for good
            </button>
          </div>
        </Sheet>
      )}
    </>
  );
}

function NewMatch({ admin, show }: { admin: boolean; show: boolean }) {
  const { data, error, reload } = useLoad<{ teams: StudioTeam[] }>("/studio/teams");
  // Somebody who left to add a team comes back with it picked.
  const [home, setHome] = useState(() => new URLSearchParams(location.search).get("home") ?? "");
  const [away, setAway] = useState(() => new URLSearchParams(location.search).get("away") ?? "");
  const [overs, setOvers] = useState(20);
  const [problem, setProblem] = useState("");
  const [busy, setBusy] = useState(false);
  const [practice, setPractice] = useState(false);
  const [listed, setListed] = useState(show);
  const pick = (id: string) => {
    if (home === id) return setHome("");
    if (away === id) return setAway("");
    if (!home) setHome(id);
    else setAway(id);
  };
  const h = data?.teams.find((t) => t.id === home);
  const a = data?.teams.find((t) => t.id === away);

  async function create(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const at = String(f.get("startsAt") ?? "");
    setBusy(true);
    setProblem("");
    try {
      const { id } = await api<{ id: string }>("POST", "/studio/matches", {
        home,
        away,
        overs,
        practice,
        listed,
        title: String(f.get("title") || "") || (practice ? undefined : `${h!.short} v ${a!.short}`),
        venue: f.get("venue"),
        startsAt: at ? new Date(at).toISOString() : null,
      });
      await refreshSession(); // the first match gives an account its own place in Studio
      await go(`/studio/match/${id}`);
    } catch (err) {
      setProblem((err as ApiError).message);
      setBusy(false);
    }
  }
  if (error) return <Trouble message={error.message} again={reload} />;
  return (
    <form className="new-match" onSubmit={create}>
      <PageHead title="New match" about="Pick two teams and the overs. Everything else can wait until match day." />
      <fieldset className="choose">
        <legend>Who is playing?</legend>
        {!data ? (
          <Bones n={3} />
        ) : (
          <div className="team-grid">
            {data.teams.map((t) => (
              <button
                key={t.id}
                type="button"
                className="tile team"
                style={inKit(t.colour)}
                aria-pressed={t.id === home || t.id === away}
                disabled={t.players.length < 2 || (!!home && !!away && t.id !== home && t.id !== away)}
                onClick={() => pick(t.id)}
              >
                <Crest team={t} size="large" />
                <strong>{t.name}</strong>
                <small>{t.players.length < 2 ? "Needs players" : plural(t.players.length, "player")}</small>
              </button>
            ))}
            <Link className="tile team add" href={`/studio/teams/new?for=match${home ? `&home=${home}` : ""}`}>
              <Icon name="plus" />
              <strong>Add a team</strong>
              <small>Paste your list</small>
            </Link>
          </div>
        )}
      </fieldset>
      <fieldset className="choose">
        <legend>Overs a side</legend>
        <div className="chips">
          {[5, 10, 12, 15, 20, 25, 40, 50].map((n) => (
            <button key={n} type="button" className="chip" aria-pressed={overs === n} onClick={() => setOvers(n)}>
              {n}
            </button>
          ))}
          <label className="chip-input">
            <span className="sr">Other number of overs</span>
            <input
              inputMode="numeric"
              placeholder="Other"
              maxLength={2}
              onChange={(e) => {
                const n = Number(e.target.value);
                if (n >= 1 && n <= 50) setOvers(n);
              }}
            />
          </label>
        </div>
      </fieldset>
      <div className="two-fields">
        <label className="field">
          Title
          <input
            name="title"
            maxLength={60}
            placeholder={h && a ? `${h.short} v ${a.short}` : "Sunday League, final"}
          />
        </label>
        <label className="field">
          Ground
          <input name="venue" maxLength={80} placeholder="Optional" />
        </label>
        <label className="field">
          Starts
          <input name="startsAt" type="datetime-local" />
          <small>Leave empty to start now.</small>
        </label>
      </div>
      <fieldset className="choose">
        <legend>Who can find it?</legend>
        <p className="hint">Anyone you send the link to can watch, whatever you choose here.</p>
        <label className="check">
          <input
            type="checkbox"
            checked={listed && !practice}
            disabled={practice}
            onChange={(e) => setListed(e.target.checked)}
          />
          <span>
            {admin ? "Show it on the Matches page" : "Ask for a place on the Matches page"}
            <small>
              {admin
                ? "Everyone who visits the site can find it there."
                : "Everyone can find it there. An admin has a look first."}
            </small>
          </span>
        </label>
        <label className="check">
          <input type="checkbox" checked={practice} onChange={(e) => setPractice(e.target.checked)} />
          <span>
            This is only for practice
            <small>The simulator can bowl for you, and the match is archived after two days.</small>
          </span>
        </label>
      </fieldset>
      {problem && (
        <p className="error" role="alert">
          {problem}
        </p>
      )}
      <div className="sheet-foot">
        <button
          type="button"
          className="btn quiet"
          onClick={() => void startPractice(home && away ? { home, away, overs } : {})}
        >
          Skip setup, just let me score
        </button>
        <button className="btn primary big" disabled={!h || !a || busy}>
          {h && a ? `Create ${h.short} v ${a.short}` : "Pick two teams"}
        </button>
      </div>
    </form>
  );
}
