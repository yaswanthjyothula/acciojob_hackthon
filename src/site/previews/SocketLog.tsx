import type { LiveState } from "../../lib/live.ts";

const FIELDS = ["type", "seq", "innings", "over", "ball", "runs", "isWicket", "score", "wickets"];

/** The demo's real messages as they arrive, cut down to a few fields so they fit. */
export function SocketLog({ live }: { live: LiveState }) {
  const balls = live.balls.slice(-3);
  return (
    <figure className="terminal">
      <div className="terminal-bar" aria-hidden="true">
        <i />
        <i />
        <i />
      </div>
      <pre tabIndex={0} aria-label="Live messages from the demo match">
        <code>
          <span className="t-ask">
            $ wscat -c "{location.protocol === "https:" ? "wss" : "ws"}://{location.host}/ws?matchId=demo&since=
            {balls[0] ? balls[0].seq - 1 : 0}"
          </span>
          {"\n"}
          {balls.map((b) => (
            <span key={b.seq} className="t-line">
              {JSON.stringify(b, FIELDS)}
              {"\n"}
            </span>
          ))}
        </code>
      </pre>
      <figcaption>
        Live from the demo match, shortened. Each ball also carries the batter, the bowler and a line of commentary.
      </figcaption>
    </figure>
  );
}
