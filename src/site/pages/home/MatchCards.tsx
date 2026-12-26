import type { MatchInfo } from "../../../../shared/types.ts";
import { oversWords } from "../../../../shared/cricket.ts";
import { useBoard } from "../../../lib/board.ts";
import { Crest, inKit, Link, whenText } from "../../../ui/bits.tsx";

const LABEL = { live: "Live", break: "Innings break", scheduled: "Coming up", finished: "Finished" } as const;
const ORDER = { live: 0, break: 0, scheduled: 1, finished: 2 } as const;

function Card({ m }: { m: MatchInfo }) {
  const on = m.status === "live" || m.status === "break";
  const bat = m.batting.id === m.home.id;
  const line = (home: boolean) => {
    const team = home ? m.home : m.away;
    const s = m.status === "scheduled" ? null : home === bat ? m.score : m.first?.score;
    return (
      <p className="mc-side">
        <Crest team={team} size="small" />
        <strong>{team.name}</strong>
        {s && (
          <span className="num">
            <b>
              {s.runs}/{s.wickets}
            </b>
            <small>{oversWords(s.legalBalls)}</small>
          </span>
        )}
      </p>
    );
  };
  return (
    <li>
      <Link href={`/match/${m.id}`} className={`match-card ${on ? "is-on" : ""}`} style={inKit(m.batting.colour)}>
        <p className="mc-top">
          <span className={`badge ${on ? "kit" : ""}`}>
            {m.status === "live" && <span className="live-dot" />}
            {LABEL[m.status]}
          </span>
          <span>{m.title}</span>
        </p>
        {line(true)}
        {line(false)}
        <p className="mc-foot">
          {m.result ??
            (m.status === "scheduled"
              ? m.startsAt
                ? whenText(m.startsAt)
                : "Start time to be decided"
              : m.venue || `${m.overs} overs a side`)}
        </p>
      </Link>
    </li>
  );
}

/** Every match on the public list: being played first, then to come, then the results. */
export function MatchCards() {
  const list = useBoard();
  const all = list?.toSorted((a, b) => ORDER[a.status] - ORDER[b.status]).slice(0, 6);
  return (
    <section className="band matches" id="matches">
      <div className="split">
        <h2>Matches</h2>
        <p className="muted">
          The demo match never ends, so there is always one to watch. The rest are scored by people.
        </p>
      </div>
      {all ? (
        <ul className="match-cards">
          {all.map((m) => (
            <Card key={m.id} m={m} />
          ))}
          <li>
            <Link href="/studio" className="match-card add">
              <strong>Your match here</strong>
              <span>Set it up in Studio. It takes about five minutes.</span>
            </Link>
          </li>
        </ul>
      ) : (
        <p className="hint">Fetching the matches.</p>
      )}
    </section>
  );
}
