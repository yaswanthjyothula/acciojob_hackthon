import { useEffect, useState } from "react";
import type { Desk, Outcome } from "../../../shared/desk.ts";
import { Icon } from "../../ui/icons.tsx";
import type { Press } from "./store.ts";

export type Extra = NonNullable<Outcome["extra"]>;
const EXTRAS: [Extra, string, string][] = [
  ["wide", "Wide", "D"],
  ["noball", "No-ball", "N"],
  ["bye", "Bye", "B"],
  ["legbye", "Leg bye", "L"],
];

const RUNS = [0, 1, 2, 3, 4, 5, 6];

/** Turns a number, and the extra it was pressed with, into a ball. */
export function outcome(runs: number, extra: Extra | null, offBat = true): Outcome {
  if (!extra) return { bat: runs };
  if (extra === "wide") return { extra, extras: 1 + runs };
  if (extra === "noball") return offBat ? { extra, extras: 1, bat: runs } : { extra, extras: 1 + runs };
  return { extra, extras: runs };
}

/**
 * The scoring pad. A number scores the ball. An extra waits for the runs that came with it,
 * and pressing it twice means nothing more was run.
 */
export function Pad({
  desk,
  onBall,
  onWicket,
  onUndo,
  onSwap,
  undoes,
  paused,
}: {
  desk: Desk;
  onBall(p: Press): void;
  onWicket(extra: Extra | null): void;
  onUndo(): void;
  onSwap(): void;
  undoes: string | null;
  paused: boolean;
}) {
  const [extra, setExtra] = useState<Extra | null>(null);
  const [offBat, setOffBat] = useState(true);
  useEffect(() => {
    setExtra(null);
    setOffBat(true);
  }, [desk.seq]);

  const score = (n: number) => {
    if ((extra === "bye" || extra === "legbye") && n === 0) return;
    navigator.vibrate?.(n >= 4 ? [12, 40, 12] : 10);
    onBall({ kind: "ball", ball: outcome(n, extra, offBat) });
    setExtra(null);
  };
  /** The first press on an extra waits for the runs. A second press means "just the one". */
  const arm = (e: Extra) => {
    if (extra === e) return score(e === "bye" || e === "legbye" ? 1 : 0);
    setExtra(e);
    setOffBat(true);
  };

  useEffect(() => {
    if (paused) return;
    const key = (e: KeyboardEvent) => {
      if (
        e.ctrlKey ||
        e.metaKey ||
        e.altKey ||
        e.repeat ||
        document.querySelector("dialog[open]") ||
        (e.target as HTMLElement).closest?.("input, textarea, select")
      )
        return;
      const k = e.key.toLowerCase();
      const run = "0123456".indexOf(k);
      const hit = EXTRAS.find(([, , letter]) => letter.toLowerCase() === k);
      if (run >= 0) score(run);
      else if (hit) arm(hit[0]);
      else if (k === "w") onWicket(extra);
      else if (k === "z") onUndo();
      else if (k === "s") onSwap();
      else if (k === "escape") setExtra(null);
      else return;
      e.preventDefault();
    };
    addEventListener("keydown", key);
    return () => removeEventListener("keydown", key);
  });

  const name = EXTRAS.find(([e]) => e === extra)?.[1];
  const words = (n: number) =>
    extra === "wide"
      ? n
        ? `Wide and ${n} run`
        : "Only the wide"
      : extra === "noball"
        ? n
          ? `No-ball and ${n} ${offBat ? "off the bat" : "byes"}`
          : "Only the no-ball"
        : extra
          ? `${n} ${name!.toLowerCase()}${n > 1 ? "s" : ""}`
          : n === 0
            ? "No run"
            : `${n} run${n > 1 ? "s" : ""}`;
  return (
    <div className="pad" role="group" aria-label="Scoring pad">
      <div className="pad-ask" role="status">
        {extra ? (
          <>
            <p>
              <strong>{name}.</strong>{" "}
              {extra === "wide" ? "How many did they run?" : extra === "noball" ? "How many more?" : "How many?"}
            </p>
            {extra === "noball" && (
              <div className="switch">
                <button aria-pressed={offBat} onClick={() => setOffBat(true)}>
                  Off the bat
                </button>
                <button aria-pressed={!offBat} onClick={() => setOffBat(false)}>
                  Byes
                </button>
              </div>
            )}
            <button className="btn plain small" onClick={() => setExtra(null)}>
              Cancel
            </button>
          </>
        ) : desk.freeHit ? (
          <p>
            <strong className="badge kit">Free hit</strong> The batter can only be run out.
          </p>
        ) : null}
      </div>
      <div className="keys">
        {RUNS.map((n) => (
          <button
            key={n}
            className={`key n${n}`}
            disabled={paused || (n === 0 && (extra === "bye" || extra === "legbye"))}
            aria-label={words(n)}
            aria-keyshortcuts={String(n)}
            onClick={() => score(n)}
          >
            <b>{extra === "wide" || extra === "noball" ? `+${n}` : n}</b>
            {n === 0 && <small>{extra ? "only that" : "dot"}</small>}
          </button>
        ))}
        <button
          className="key out"
          disabled={paused}
          aria-keyshortcuts="W"
          aria-label="Wicket"
          onClick={() => onWicket(extra)}
        >
          <b>W</b>
          <small>wicket</small>
        </button>
        {EXTRAS.map(([e, label, key]) => (
          <button
            key={e}
            className="key ext"
            aria-pressed={extra === e}
            aria-keyshortcuts={key}
            disabled={paused || (!!extra && extra !== e)}
            onClick={() => arm(e)}
          >
            <b>{label}</b>
            <small>{extra === e ? "again for just that" : <kbd>{key}</kbd>}</small>
          </button>
        ))}
        <button className="key act" aria-keyshortcuts="Z" disabled={!undoes} onClick={onUndo}>
          <Icon name="undo" />
          <span>
            <b>Undo</b>
            <small>{undoes ?? "nothing yet"}</small>
          </span>
        </button>
        <button className="key act" aria-keyshortcuts="S" disabled={paused} onClick={onSwap}>
          <Icon name="swap" />
          <span>
            <b>Swap ends</b>
            <small>wrong one facing</small>
          </span>
        </button>
      </div>
    </div>
  );
}
