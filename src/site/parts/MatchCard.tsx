import "../../styles/matches.css";
import { oversWords } from "../../../shared/cricket.ts";
import type { MatchInfo } from "../../../shared/types.ts";
import { Crest, inKit, Link, whenText } from "../../ui/bits.tsx";

const LABEL = { live: "Live", break: "Innings break", scheduled: "Coming up", finished: "Finished" } as const;
export const isOn = (m: MatchInfo) => m.status === "live" || m.status === "break";

/** One match on the public list: who is playing, the score, and what is going on. */
export function MatchCard({ m }: { m: MatchInfo }) {
  const on = isOn(m);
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

/** Where the next match could be yours. */
export const YourMatch = () => (
  <li>
    <Link href="/studio" className="match-card add">
      <strong>Your match here</strong>
      <span>Set it up in Studio. It takes about five minutes.</span>
    </Link>
  </li>
);
