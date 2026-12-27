import { useCallback, useEffect, useEffectEvent, useState } from "react";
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
  }, [id]);
  useEffect(() => {
    load().catch(() => {}); // the next over tries again
  }, [load, token, live.match?.fixture]);

  /** An over has ended. If this fan had called it, tell them how they did. */
  const settle = useEffectEvent(async (done: NonNullable<LiveState["overs"]>) => {
    const thisOver = (p: Prediction) =>
      p.fixture === done.fixture && p.innings === done.innings && p.over === done.over;
    if (!mine.some((p) => p.status === "open" && thisOver(p))) return;
    const p = (await load())?.find(thisOver);
    if (!p) return;
    const points = `${p.points} ${p.points === 1 ? "point" : "points"}`;
    toast(
      `Over ${p.over} went for ${p.actualRuns}. You picked ${p.bucket} and scored ${points}.`,
      p.points ? "good" : "info",
    );
  });
  const { overs } = live;
  useEffect(() => {
    if (overs) settle(overs).catch(() => {});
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
