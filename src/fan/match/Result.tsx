import "../../styles/fan.css";
import "../../styles/match.css";
import "../../styles/pages.css";
import type { Snapshot } from "../../../shared/types.ts";
import { useLoad, useTitle } from "../../lib/hooks.ts";
import { share } from "../../lib/share.ts";
import { Bones, inKit, Link } from "../../ui/bits.tsx";
import { Icon } from "../../ui/icons.tsx";
import { CardPanel } from "./Card.tsx";
import { SummaryBox } from "./SummaryBox.tsx";

/** /match/demo/84: one finished match of the demo league. The live page has moved on to the next by now. */
export default function Result({ id, fixture }: { id: string; fixture: number }) {
  const { data, error } = useLoad<Snapshot>(`/matches/${id}/results/${fixture}`);
  const m = data?.match;
  useTitle(m ? `${m.result}, match ${fixture} | Krikbuzz Live` : "Result | Krikbuzz Live");
  if (error)
    return (
      <main className="message" id="content" tabIndex={-1}>
        <h1>{error.status === 404 ? "That match isn't finished" : "That scorecard didn't load"}</h1>
        <p>
          {error.status === 404
            ? "It may still be on, or the link may be missing a piece."
            : "Check your connection, then reload the page."}
        </p>
        <div className="row">
          <Link className="btn primary" href="/match/demo">
            Watch the live match
          </Link>
          <Link className="btn quiet" href="/matches">
            See every match
          </Link>
        </div>
      </main>
    );
  if (!m)
    return (
      <main className="message waiting" id="content">
        <Bones n={8} />
      </main>
    );
  const [first, second] = data.innings;
  const won = m.score.runs > m.first!.score.runs ? m.batting : m.first!.team;
  return (
    <main id="content" className="result-page" tabIndex={-1} style={inKit(won.colour)}>
      <header className="kit-top">
        <div className="band page-head">
          <nav aria-label="You are here">
            <Link href="/matches">Matches</Link>
          </nav>
          <h1>{m.result}</h1>
          <p className="lede">
            {m.home.name} against {m.away.name}. Match {fixture} of the demo league{m.venue ? `, at ${m.venue}` : ""}.
          </p>
          <div className="row">
            <Link className="btn primary big" href={`/match/${id}`}>
              Watch the match on now
            </Link>
            <button type="button" className="btn quiet big" onClick={() => void share(m.result!, location.href)}>
              <Icon name="share" />
              Share
            </button>
          </div>
        </div>
      </header>
      <div className="band result-body">
        <div className="stack">
          {[second, first].map(
            (c) =>
              c?.summary && (
                <SummaryBox
                  key={c.innings}
                  summary={c.summary}
                  title={c.summary.headline === m.result ? "The chase" : undefined}
                  colour={c.batting.colour}
                />
              ),
          )}
          <nav className="row" aria-label="Other matches">
            {fixture > 1 && (
              <Link className="btn quiet" href={`/match/${id}/${fixture - 1}`}>
                Match {fixture - 1}
              </Link>
            )}
            <Link className="btn quiet" href={`/match/${id}/${fixture + 1}`}>
              Match {fixture + 1}
            </Link>
          </nav>
        </div>
        <section className="panel">
          <CardPanel live={{ match: m, innings: data.innings, balls: data.balls, latest: null }} />
        </section>
      </div>
    </main>
  );
}
