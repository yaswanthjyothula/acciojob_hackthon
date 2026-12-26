import { oversText } from "../../../shared/cricket.ts";
import type { LiveState } from "../../lib/live.ts";
import { Crest, Link } from "../../ui/bits.tsx";

/** A family group with a link in it. The people are examples; the score in the card is live. */
export function GroupChat({ live }: { live: LiveState }) {
  const m = live.match;
  return (
    <div
      className="group-chat"
      role="group"
      aria-label="An example: a family chat group where one person shares a live match link, and nobody has to ask for the score again"
    >
      <p className="gc-top">
        <strong>Sunday cricket family</strong>
        <span>Amma, Dev, Nani, Papa, Riya</span>
      </p>
      <p className="gc-in">
        <b>Papa</b>What's the score? I'm stuck at work
      </p>
      <div className="gc-out">
        <Link href="/match/demo" className="gc-card">
          {m && (
            <>
              <Crest team={m.batting} size="small" />
              <span>
                <b className="num">
                  {m.batting.short} {m.score.runs}/{m.score.wickets}
                </b>
                <small className="num">
                  {oversText(m.score.legalBalls)} overs v {m.bowling.short}
                </small>
              </span>
            </>
          )}
        </Link>
        <span>Open this. It updates by itself</span>
      </div>
      <p className="gc-in">
        <b>Nani</b>I can see every ball!
      </p>
      <p className="gc-in">
        <b>Papa</b>Tell Dev to stop going for sixes
      </p>
    </div>
  );
}
