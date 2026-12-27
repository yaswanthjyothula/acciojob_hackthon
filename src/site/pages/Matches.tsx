import { useState } from "react";
import "../../styles/pages.css";
import type { League, LeagueResult } from "../../../shared/site.ts";
import type { MatchInfo } from "../../../shared/types.ts";
import { useBoard } from "../../lib/board.ts";
import { useLoad } from "../../lib/hooks.ts";
import { agoText, Bones, Crest, Link } from "../../ui/bits.tsx";
import { Icon } from "../../ui/icons.tsx";
import { isOn, MatchCard, YourMatch } from "../parts/MatchCard.tsx";

const SHOW = { all: "All", on: "On now", next: "Coming up", done: "Results" } as const;
type Show = keyof typeof SHOW;
const FIRST = 6;

/** Net run rate the way every league writes it: +0.85, −0.39, or 0.00. */
const rateText = (rate: number) => {
  const size = Math.abs(rate).toFixed(2);
  return size === "0.00" ? size : `${rate > 0 ? "+" : "−"}${size}`;
};

/** The demo league so far. It starts again every twelve matches, so there is always something to play for. */
function Table({ league }: { league: League }) {
  const { season, played, of, table, champion } = league;
  const over = played === of;
  return (
    <section className="league" aria-labelledby="league">
      <h2 id="league">Demo league table</h2>
      <p className="muted">
        {over
          ? `Season ${season} is over, and ${table[0]!.team.name} won it.`
          : `Season ${season}, ${played} of ${of} matches played.${champion ? ` ${champion.team.name} won season ${champion.season}.` : ""}`}
      </p>
      <table>
        <thead>
          <tr>
            <th scope="col">Team</th>
            <th scope="col" className="n">
              <abbr title="Played">P</abbr>
            </th>
            <th scope="col" className="n">
              <abbr title="Won">W</abbr>
            </th>
            <th scope="col" className="n">
              <abbr title="Lost">L</abbr>
            </th>
            <th scope="col" className="n">
              <abbr title="Net run rate">NRR</abbr>
            </th>
            <th scope="col" className="n">
              <abbr title="Points">Pts</abbr>
            </th>
          </tr>
        </thead>
        <tbody>
          {table.map((r) => (
            <tr key={r.team.id}>
              <th scope="row">
                <Crest team={r.team} size="small" />
                <span>{r.team.name}</span>
              </th>
              <td className="n">{r.played}</td>
              <td className="n">{r.won}</td>
              <td className="n">{r.lost}</td>
              <td className="n">{rateText(r.rate)}</td>
              <td className="n strong">{r.points}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="hint">Two points for a win and one for a tie. Then net run rate decides.</p>
    </section>
  );
}

function Result({ r }: { r: LeagueResult }) {
  return (
    <li>
      <Link href={`/match/demo/${r.fixture}`} className="result">
        <strong>{r.headline ?? r.result}</strong>
        <span className="result-sides">
          {[r.first, r.second].map((s) => (
            <span key={s.team.id}>
              <Crest team={s.team} size="small" />
              <span className="sr">{s.team.name}</span>
              <span className="num">
                {s.runs}/{s.wickets}
              </span>
            </span>
          ))}
        </span>
        <small>
          Match {r.fixture}, {r.at ? agoText(r.at) : "just now"}
        </small>
      </Link>
    </li>
  );
}

/** Every match on the public list, and the demo's league. */
export default function Matches() {
  const board = useBoard();
  const { data: league } = useLoad<League>("/site/league", 20_000);
  const [text, setText] = useState("");
  const [show, setShow] = useState<Show>("all");
  const [more, setMore] = useState(false);
  const term = text.trim().toLowerCase();
  const has = (...words: (string | null | undefined)[]) => !term || words.join(" ").toLowerCase().includes(term);
  const list = (board ?? []).filter((m) =>
    has(m.title, m.venue, m.home.name, m.home.short, m.away.name, m.away.short, m.result),
  );
  const demo = (league?.results ?? []).filter((r) =>
    has(
      r.headline,
      r.result,
      r.first.team.name,
      r.first.team.short,
      r.second.team.name,
      r.second.team.short,
      `match ${r.fixture}`,
    ),
  );
  const groups: Record<Exclude<Show, "all">, MatchInfo[]> = {
    on: list.filter(isOn),
    next: list.filter((m) => m.status === "scheduled"),
    done: list.filter((m) => m.status === "finished"),
  };
  const wants = (k: Show) => show === "all" || show === k;
  const found = groups.on.length + groups.next.length + groups.done.length + demo.length;
  return (
    <main id="content" tabIndex={-1}>
      <header className="kit-top">
        <div className="band page-head">
          <h1>Every match, live and finished</h1>
          <p className="lede">
            The demo league plays all day and night, so there's always one on. The rest are scored by people, on a phone
            at the ground.
          </p>
        </div>
      </header>
      <div className="band finder">
        <div className="finder-bar">
          <label className="search">
            <Icon name="search" />
            <span className="sr">Search matches</span>
            <input
              type="search"
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder="Search by team or ground"
            />
          </label>
          <div className="chips" role="group" aria-label="Which matches">
            {(Object.keys(SHOW) as Show[]).map((k) => (
              <button key={k} type="button" className="chip" aria-pressed={show === k} onClick={() => setShow(k)}>
                {SHOW[k]}
              </button>
            ))}
          </div>
        </div>
        {!board ? (
          <Bones n={8} />
        ) : (
          <div className="fixtures">
            {term && (
              <p className="hint" role="status">
                {found ? `${found} found.` : `Nothing here matches "${text.trim()}". Try a team's name.`}
              </p>
            )}
            {wants("on") && (!term || groups.on.length > 0) && (
              <section aria-labelledby="on-now">
                <h2 id="on-now">On now</h2>
                <ul className="match-cards">
                  {groups.on.map((m) => (
                    <MatchCard key={m.id} m={m} />
                  ))}
                  {!term && <YourMatch />}
                </ul>
              </section>
            )}
            {wants("next") && (groups.next.length > 0 || (show === "next" && !term)) && (
              <section aria-labelledby="coming-up">
                <h2 id="coming-up">Coming up</h2>
                {groups.next.length ? (
                  <ul className="match-cards">
                    {groups.next.map((m) => (
                      <MatchCard key={m.id} m={m} />
                    ))}
                  </ul>
                ) : (
                  <p className="empty">
                    Nothing is planned yet.{" "}
                    <Link className="link" href="/studio">
                      Set up a match
                    </Link>{" "}
                    and it can be the first.
                  </p>
                )}
              </section>
            )}
            {league && wants("done") && !term && <Table league={league} />}
            {wants("done") && (groups.done.length > 0 || demo.length > 0) && (
              <section aria-labelledby="results">
                <h2 id="results">Results</h2>
                {groups.done.length > 0 && (
                  <ul className="match-cards">
                    {groups.done.map((m) => (
                      <MatchCard key={m.id} m={m} />
                    ))}
                  </ul>
                )}
                {demo.length > 0 && (
                  <ul className="results">
                    {demo.slice(0, more || term ? undefined : FIRST).map((r) => (
                      <Result key={r.fixture} r={r} />
                    ))}
                  </ul>
                )}
                {!more && !term && demo.length > FIRST && (
                  <button type="button" className="btn quiet" onClick={() => setMore(true)}>
                    Show earlier results
                  </button>
                )}
              </section>
            )}
          </div>
        )}
      </div>
    </main>
  );
}
