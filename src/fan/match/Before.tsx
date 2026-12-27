import type { SquadPlayer, Team } from "../../../shared/types.ts";
import { useNow } from "../../lib/hooks.ts";
import type { LiveState } from "../../lib/live.ts";
import { share, whatsApp } from "../../lib/share.ts";
import { Crest, Link, whenText, Wordmark } from "../../ui/bits.tsx";
import { Icon } from "../../ui/icons.tsx";
import { Account } from "../../ui/Auth.tsx";

const ROLE = { bat: "Batter", wk: "Keeper", ar: "All-rounder", bowl: "Bowler" } as const;

function Squad({ team, players }: { team: Team; players: SquadPlayer[] }) {
  return (
    <section className="panel">
      <h2 className="squad-name">
        <Crest team={team} />
        {team.name}
      </h2>
      {players.length ? (
        <ol className="squad">
          {players.map((p) => (
            <li key={p.id}>
              <span>
                {p.name}
                {p.captain && <span className="badge">Captain</span>}
              </span>
              <small>
                {ROLE[p.role]}
                {p.style ? `, ${p.style}` : ""}
              </small>
            </li>
          ))}
        </ol>
      ) : (
        <p className="hint">The team hasn't been named yet.</p>
      )}
    </section>
  );
}

/** The two largest units that still matter: days and hours, then hours and minutes, then minutes and seconds. */
function countdown(ms: number): [number, string][] {
  const s = Math.max(0, Math.floor(ms / 1000));
  const units: [number, string][] = [
    [Math.floor(s / 86_400), "day"],
    [Math.floor(s / 3600) % 24, "hour"],
    [Math.floor(s / 60) % 60, "minute"],
    [s % 60, "second"],
  ];
  const first = units.findIndex(([n]) => n > 0);
  return first === 0 || first === 1 ? units.slice(first, first + 2) : units.slice(2); // the last hour, down to zero
}

/** The match page before the first ball: when, where, who, and a link to send round. It turns live by itself. */
export function Before({ live, id }: { live: LiveState; id: string }) {
  const m = live.match!;
  const now = useNow(1000);
  const at = m.startsAt ? new Date(m.startsAt).getTime() : null;
  const url = `${location.origin}/match/${id}`;
  const toss = m.toss && [m.home, m.away].find((t) => t.id === m.toss!.winner);
  return (
    <div className="match">
      <header className="sb on-kit coming">
        <div className="sb-bar">
          <Wordmark />
          <div className="sb-tools">
            <Account quiet="btn plain" />
          </div>
        </div>
        <div className="coming-main">
          <h1>
            <span>
              <Crest team={m.home} size="large" />
              {m.home.name}
            </span>
            <i>v</i>
            <span>
              <Crest team={m.away} size="large" />
              {m.away.name}
            </span>
          </h1>
          {toss ? (
            <p className="sb-say">
              {toss.name} won the toss and chose to {m.toss!.choice === "bat" ? "bat" : "bowl"}. The first ball is
              close.
            </p>
          ) : at && at > now ? (
            <>
              <p className="countdown num" role="timer">
                {countdown(at - now).map(([n, unit]) => (
                  <span key={unit}>
                    <b>{n}</b>
                    {n === 1 ? unit : `${unit}s`}
                  </span>
                ))}
              </p>
              <p className="sb-say">
                {whenText(at)}
                {m.venue && `, ${m.venue}`}
              </p>
            </>
          ) : (
            <p className="sb-say">
              {at ? "Waiting for the scorer to start." : "The start time hasn't been set."}
              {m.venue && ` ${m.venue}.`}
            </p>
          )}
          <div className="row">
            <button type="button" className="btn primary" onClick={() => void share(m.title, url)}>
              <Icon name="share" />
              Share the link
            </button>
            <a
              className="btn quiet"
              href={whatsApp(`${m.home.name} v ${m.away.name}, live here:`, url)}
              target="_blank"
              rel="noreferrer"
            >
              Send on WhatsApp
            </a>
          </div>
          <p>Leave this page open. It goes live with the first ball.</p>
        </div>
      </header>
      <main id="content" className="cols two" tabIndex={-1}>
        <Squad team={m.home} players={live.squads[m.home.id] ?? []} />
        <Squad team={m.away} players={live.squads[m.away.id] ?? []} />
        <p className="hint">
          While you wait, there is always a match on:{" "}
          <Link className="link" href="/match/demo">
            watch the demo
          </Link>
          .
        </p>
      </main>
    </div>
  );
}
