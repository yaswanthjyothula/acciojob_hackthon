import "../../styles/overlay.css";
import { oversText } from "../../../shared/cricket.ts";
import type { LiveState } from "../../lib/live.ts";
import { Crest, OverStrip } from "../../ui/bits.tsx";
import { standsAt } from "../parts/standsAt.ts";

/** The strip itself. Sized in em, so it fits a 1920-wide video and a small preview of one. */
export function ScoreBar({ live }: { live: LiveState }) {
  const m = live.match;
  const b = m && live.latest?.innings === m.innings ? live.latest : null;
  const card = m && live.innings.find((c) => c.innings === m.innings);
  const crease = card?.batters.filter((x) => !x.out && (x.id === b?.batter.id || x.id === b?.nonStriker.id)) ?? [];
  const bowler = card?.bowlers.find((x) => x.id === b?.bowler.id);
  const shout = b?.isWicket ? "Out" : b?.runsBat === 6 ? "Six" : b?.runsBat === 4 ? "Four" : "";
  if (!m) return null;
  return (
    <section className="ov" aria-label="Live score">
      <div className="ov-score">
        <Crest team={m.batting} />
        <p>
          <b className="num">
            {m.score.runs}
            <i>/</i>
            {m.score.wickets}
          </b>
          <span className="num">{oversText(m.score.legalBalls)} overs</span>
        </p>
      </div>
      <dl className="ov-in">
        {crease.map((x) => (
          <div key={x.id} className={x.id === b?.batter.id ? "is-facing" : ""}>
            <dt>{x.name}</dt>
            <dd className="num">
              <b>{x.runs}</b> {x.balls}
            </dd>
          </div>
        ))}
      </dl>
      <div className="ov-bowl">
        {bowler && (
          <p>
            <span>{bowler.name}</span>
            <b className="num">
              {bowler.wickets}/{bowler.runs}
            </b>
          </p>
        )}
        {m.status !== "finished" && <OverStrip balls={live.balls} />}
      </div>
      <p className="ov-say">{standsAt(m, live.latest)}</p>
      {shout && live.status === "live" && (
        <p key={b!.seq} className={`ov-shout ${b!.isWicket ? "is-out" : ""}`} aria-hidden="true">
          {shout}
        </p>
      )}
    </section>
  );
}
