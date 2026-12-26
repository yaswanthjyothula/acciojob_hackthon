import { useNow } from "../../lib/hooks.ts";
import type { LiveState } from "../../lib/live.ts";
import { agoText, Ball3, dateText, timeText } from "../../ui/bits.tsx";

/** A locked phone when a wicket falls. The words are the ones the server sends, about the last wicket in the demo. */
export function Notice({ live }: { live: LiveState }) {
  const b = live.balls.findLast((x) => x.isWicket);
  const now = useNow(10_000);
  return (
    <div className="lock">
      <p className="lock-date">{dateText(now)}</p>
      <p className="lock-time num">{timeText(now).replace(/\s?[ap]m/i, "")}</p>
      {b ? (
        <div key={b.seq} className="lock-note">
          <Ball3 />
          <p>
            <strong>
              Wicket! {b.batting} {b.score.runs}/{b.score.wickets}
            </strong>
            <span>
              {b.out!.id === b.batter.id
                ? `${b.batter.name} ${b.wicketKind} for ${b.batter.runs} off ${b.batter.balls}. Bowler: ${b.bowler.name}.`
                : `${b.out!.name} run out by ${b.fielder}.`}
            </span>
          </p>
          <small>{agoText(b.bowledAt, now)}</small>
        </div>
      ) : (
        <div className="lock-note">
          <Ball3 />
          <p>
            <strong>No wickets yet in this innings</strong>
            <span>The next one lands here.</span>
          </p>
        </div>
      )}
    </div>
  );
}
