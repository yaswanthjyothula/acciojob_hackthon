import { useBoard } from "../../../lib/board.ts";
import { Link } from "../../../ui/bits.tsx";
import { MatchCard, YourMatch } from "../../parts/MatchCard.tsx";

const ORDER = { live: 0, break: 0, scheduled: 1, finished: 2 } as const;

/** The top of the public list: being played first, then to come, then the results. The Matches page has the rest. */
export function MatchCards() {
  const list = useBoard();
  const top = list && [...list].sort((a, b) => ORDER[a.status] - ORDER[b.status]).slice(0, 5);
  return (
    <section className="band matches" id="matches">
      <div className="split">
        <h2>Matches</h2>
        <p className="muted">
          The demo match never ends, so there is always one to watch. The rest are scored by people.
        </p>
      </div>
      {top ? (
        <ul className="match-cards">
          {top.map((m) => (
            <MatchCard key={m.id} m={m} />
          ))}
          <YourMatch />
        </ul>
      ) : (
        <p className="hint">Fetching the matches.</p>
      )}
      <p className="row all-matches">
        <Link className="btn quiet big" href="/matches">
          See every match and the league table
        </Link>
      </p>
    </section>
  );
}
