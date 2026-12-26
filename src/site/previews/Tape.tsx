import { useRef, useState } from "react";
import { useNow } from "../../lib/hooks.ts";
import { liveMatch, type LiveState } from "../../lib/live.ts";
import { Mark, plural } from "../../ui/bits.tsx";

const CUT = 7500;

/** The last balls with their real numbers. Cut the connection and empty places appear; reconnect and each one is filled, in order. */
export function Tape({ live }: { live: LiveState }) {
  const [from, setFrom] = useState<number | null>(null);
  const at = useRef(0);
  const now = useNow(400);
  const off = live.status !== "live";
  const lost =
    from !== null && off ? Math.min(4, Math.floor((now - at.current) / (live.match?.ballIntervalMs ?? 2500))) : 0;
  const back = !off && from !== null ? live.caughtUp : null;
  const cut = () => {
    at.current = Date.now();
    setFrom(live.seq);
    liveMatch("demo").cut(CUT);
  };
  return (
    <div className="screen">
      <div className="screen-top">
        <p role="status">
          {off && from !== null ? (
            <>
              <strong>Offline.</strong> The match carries on.
            </>
          ) : back ? (
            <>
              <strong>{plural(back.count, "missed ball")} back,</strong> in order.
            </>
          ) : (
            <strong>The live demo, ball by ball</strong>
          )}
        </p>
        <button type="button" className="btn primary small" disabled={off} onClick={cut}>
          {off ? "Reconnecting soon" : "Lose the signal"}
        </button>
      </div>
      <ol className="tape">
        {Array.from({ length: lost }, (_, i) => (
          <li key={live.seq + lost - i} className="is-lost">
            <span className="num">{live.seq + lost - i}</span>
            <span className="mark empty" />
            <span>Missed, not lost</span>
          </li>
        ))}
        {live.balls
          .slice(lost ? -(6 - lost) : -6)
          .reverse()
          .map((b) => (
            <li key={b.seq} className={back && b.seq > from! && b.seq <= from! + back.count ? "is-late" : ""}>
              <span className="num">{b.seq}</span>
              <Mark ball={b} />
              <span>{b.commentary}</span>
            </li>
          ))}
      </ol>
    </div>
  );
}
