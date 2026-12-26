import { useCallback, useEffect, useState } from "react";
import { BUCKETS, type Bucket, type MatchInfo, type Prediction } from "../../../shared/types.ts";
import { api, ApiError, getSession } from "../../lib/api.ts";
import { toast, useSession } from "../../lib/hooks.ts";
import type { LiveState } from "../../lib/live.ts";
import { signIn } from "../../ui/Auth.tsx";

const NAMES: Record<Bucket, string> = { "0-5": "Quiet", "6-10": "Steady", "11+": "Big" };

/** The next over a fan can still call. Late in the first innings, that is the first over of the second. */
export const openOver = (m: MatchInfo) => m.nextOver ?? (m.innings === 1 ? { innings: 2, over: 1 } : null);

export function usePredictions(live: LiveState) {
  const session = useSession();
  const [mine, setMine] = useState<Prediction[]>([]);
  const id = live.match?.id;
  const token = session?.token;
  const load = useCallback(async () => {
    if (!id || !getSession()) return setMine([]); // read now: the fan may have signed in since this rendered
    const { predictions } = await api<{ predictions: Prediction[] }>("GET", `/matches/${id}/predictions`);
    setMine(predictions);
    return predictions;
  }, [id, token]);
  const { overs } = live;
  useEffect(() => {
    load().catch(() => {});
  }, [load, live.match?.fixture]);
  useEffect(() => {
    if (
      !overs ||
      !mine.some(
        (p) =>
          p.status === "open" && p.fixture === overs.fixture && p.innings === overs.innings && p.over === overs.over,
      )
    )
      return;
    load()
      .then((now) => {
        const p = now?.find((x) => x.fixture === overs.fixture && x.innings === overs.innings && x.over === overs.over);
        if (p)
          toast(
            `Over ${p.over} went for ${p.actualRuns}. You picked ${p.bucket} and scored ${p.points} ${p.points === 1 ? "point" : "points"}.`,
            p.points ? "good" : "info",
          );
      })
      .catch(() => {});
  }, [overs]);
  return { mine, load };
}

export function PredictBox({
  live,
  mine,
  reload,
}: {
  live: LiveState;
  mine: Prediction[];
  reload(): Promise<unknown>;
}) {
  const [busy, setBusy] = useState<Bucket | null>(null);
  const m = live.match;
  if (!m) return null;
  const next = openOver(m);
  const picked =
    next && mine.find((p) => p.innings === next.innings && p.over === next.over && p.fixture === m.fixture);
  const left = live.latest?.overDone ? 0 : 6 - (m.score.legalBalls % 6);
  const offline = live.status === "offline" || live.status === "reconnecting";

  async function pick(bucket: Bucket) {
    if (!next) return;
    if (!getSession() && !(await signIn("Create an account to save your prediction and join the leaderboard."))) return;
    setBusy(bucket);
    try {
      await api("POST", `/matches/${m!.id}/predictions`, { ...next, bucket });
      toast(`Saved: ${bucket} runs in over ${next.over}.`, "good");
    } catch (err) {
      toast(err instanceof ApiError ? err.message : "That didn't save. Try again.", "bad");
    } finally {
      await reload().catch(() => {});
      setBusy(null);
    }
  }

  if (!next)
    return (
      <p className="hint">This is the last over of the match. Predictions open again when the next match starts.</p>
    );
  return (
    <div className="calls">
      <p className="calls-ask">
        How many runs in <strong>over {next.over}</strong>
        {next.innings !== m.innings ? " of the next innings" : ""}?
      </p>
      <div className="buckets" role="group" aria-label={`Runs in over ${next.over}`}>
        {BUCKETS.map((b) => (
          <button
            key={b}
            type="button"
            className="bucket"
            aria-pressed={(picked?.bucket ?? busy) === b}
            disabled={!!picked || !!busy || offline}
            onClick={() => void pick(b)}
          >
            <strong>{b.replace("-", " to ").replace("11+", "11 or more")}</strong>
            <span>{NAMES[b]}</span>
          </button>
        ))}
      </div>
      <p className="hint" aria-live="polite">
        {picked
          ? "Your call is in. You'll get your points when the over ends."
          : offline
            ? "You can predict again once you're back online."
            : left === 0
              ? "Locks on the next ball."
              : `Locks in ${left} ${left === 1 ? "ball" : "balls"}. The right range scores 10, the one next to it 3.`}
      </p>
    </div>
  );
}
