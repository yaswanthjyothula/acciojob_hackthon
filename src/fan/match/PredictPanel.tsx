import { useState } from "react";
import type { LeaderRow, Prediction } from "../../../shared/types.ts";
import { useLoad, useSession } from "../../lib/hooks.ts";
import type { LiveState } from "../../lib/live.ts";
import { signIn } from "../../ui/Auth.tsx";
import { plural } from "../../ui/bits.tsx";
import { PredictBox } from "../parts/Predict.tsx";

/** The next over to call, the calls already made, and who is winning. */
export function PredictPanel({
  live,
  mine,
  reload,
}: {
  live: LiveState;
  mine: Prediction[];
  reload(): Promise<unknown>;
}) {
  const session = useSession();
  const [scope, setScope] = useState<"match" | "all">("all");
  const m = live.match!;
  // The address changes when an over ends or somebody logs in, and that is when the table can change.
  const { data, error } = useLoad<{ leaderboard: LeaderRow[]; me: LeaderRow | null }>(
    `/matches/${m.id}/leaderboard?scope=${scope}&v=${m.fixture}.${live.overs?.innings ?? 0}.${live.overs?.over ?? 0}.${session ? 1 : 0}`,
  );
  const [kept, setKept] = useState(data);
  if (data && data !== kept) setKept(data);
  const top = kept?.leaderboard.slice(0, 10) ?? [];
  const me = kept?.me;
  const rows = me && !top.some((r) => r.userId === me.userId) ? [...top, me] : top;
  return (
    <>
      <h2>Call the next over</h2>
      <PredictBox live={live} mine={mine} reload={reload} />
      {mine.length > 0 && (
        <ul className="picks" aria-label="Your calls in this match">
          {mine.slice(0, 5).map((p) => (
            <li key={`${p.fixture}-${p.innings}-${p.over}`}>
              <span>
                {p.innings === 1 ? "First" : "Second"} innings, over {p.over}
              </span>
              <span className="num">{p.bucket}</span>
              <strong className={p.status === "scored" ? (p.points ? "got" : "") : ""}>
                {p.status === "open"
                  ? "Waiting"
                  : p.status === "void"
                    ? "Not bowled"
                    : `${plural(p.points, "point")}, went for ${p.actualRuns}`}
              </strong>
            </li>
          ))}
        </ul>
      )}
      <div className="panel-top">
        <h2>Leaderboard</h2>
        <div className="switch" role="group" aria-label="Which leaderboard">
          <button type="button" aria-pressed={scope === "all"} onClick={() => setScope("all")}>
            All time
          </button>
          <button type="button" aria-pressed={scope === "match"} onClick={() => setScope("match")}>
            This match
          </button>
        </div>
      </div>
      {!kept ? (
        <p className="hint">
          {error ? "The leaderboard didn't load. It tries again after the next over." : "Fetching the leaderboard."}
        </p>
      ) : !rows.length ? (
        <p className="hint">Nobody has scored yet. Call the next over and take the top spot.</p>
      ) : (
        <ol className="leaders">
          {rows.map((r) => (
            <li key={r.userId} className={r.userId === session?.user.id ? "is-me" : ""}>
              <b className="num">{r.rank}</b>
              <span>
                {r.name}
                <small>
                  {plural(r.exact, "exact call")} in {r.predictions}
                </small>
              </span>
              <strong className="num">{r.points}</strong>
            </li>
          ))}
        </ol>
      )}
      {!session && (
        <button
          type="button"
          className="btn quiet"
          onClick={() => void signIn("Create an account to join the leaderboard.")}
        >
          Join the leaderboard
        </button>
      )}
    </>
  );
}
