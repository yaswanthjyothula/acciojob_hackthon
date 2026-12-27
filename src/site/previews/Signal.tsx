import { useEffect, useState } from "react";
import { Mark, plural } from "../../ui/bits.tsx";

interface Tap {
  id: number;
  runs: number;
  out: boolean;
}

const KEYS: [string, number, boolean][] = [
  ["0", 0, false],
  ["1", 1, false],
  ["2", 2, false],
  ["4", 4, false],
  ["6", 6, false],
  ["W", 0, true],
];

const ball = (t: Tap) => ({
  isWicket: t.out,
  wicketKind: t.out ? "bowled" : null,
  extraType: null,
  runs: t.runs,
  runsBat: t.runs,
});

const total = (list: Tap[]) => `${61 + list.reduce((n, t) => n + t.runs, 0)}/${2 + list.filter((t) => t.out).length}`;

/** Scoring with no network: balls wait on the phone, then go out one after another. The desk in Studio does the same. */
export function Signal() {
  const [on, setOn] = useState(false);
  const [sent, setSent] = useState<Tap[]>([]);
  const [waiting, setWaiting] = useState<Tap[]>([
    { id: 1, runs: 1, out: false },
    { id: 2, runs: 4, out: false },
  ]);
  useEffect(() => {
    if (!on || !waiting.length) return;
    const t = setTimeout(() => {
      setSent((s) => [...s, waiting[0]!]);
      setWaiting((w) => w.slice(1));
    }, 320);
    return () => clearTimeout(t);
  }, [on, waiting]);
  const tap = (runs: number, out: boolean) => setWaiting((w) => [...w, { id: Date.now() + Math.random(), runs, out }]);
  return (
    <div className="screen signal">
      <label className="check">
        <input type="checkbox" role="switch" checked={on} onChange={(e) => setOn(e.target.checked)} />
        <span>
          <strong>{on ? "The signal is back" : "No signal at the ground"}</strong>
          <small role="status">
            {waiting.length ? `${plural(waiting.length, "ball")} waiting on this phone` : "Everything has been sent"}
          </small>
        </span>
      </label>
      <div className="signal-keys" role="group" aria-label="Score a ball">
        {KEYS.map(([k, runs, out]) => (
          <button
            key={k}
            type="button"
            className={`key ${out ? "out" : runs === 4 ? "n4" : runs === 6 ? "n6" : ""}`}
            aria-label={out ? "Wicket" : plural(runs, "run")}
            onClick={() => tap(runs, out)}
          >
            <b>{k}</b>
          </button>
        ))}
      </div>
      <div className="signal-ends">
        <div>
          <p>Your phone</p>
          <b className="num">{total([...sent, ...waiting])}</b>
          <ul className="strip">
            {waiting.slice(-7).map((t) => (
              <li key={t.id}>
                <Mark ball={ball(t)} />
              </li>
            ))}
          </ul>
        </div>
        <div>
          <p>Every fan</p>
          <b className="num">{total(sent)}</b>
          <ul className="strip">
            {sent.slice(-7).map((t) => (
              <li key={t.id} className="is-new">
                <Mark ball={ball(t)} />
              </li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  );
}
