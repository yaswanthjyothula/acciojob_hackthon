import { useState } from "react";
import { Mark, timeText } from "../../ui/bits.tsx";

const four = { isWicket: false, wicketKind: null, extraType: null, runs: 4, runsBat: 4 };
const one = { ...four, runs: 1, runsBat: 1 };

/** Taking a ball back: the score changes for everyone, and the log keeps both. The names are examples. */
export function Correction() {
  const [log, setLog] = useState<{ text: string; at: number }[]>([
    { text: "Asha scored 12.4, four runs", at: Date.now() - 41_000 },
  ]);
  const step = log.length;
  const add = (text: string) => setLog((l) => [...l, { text, at: Date.now() }]);
  return (
    <div className="screen">
      <div className="fix-score">
        <p>
          <b key={step} className="num">
            {step === 1 ? "91/2" : step === 2 ? "87/2" : "88/2"}
          </b>
          <span className="num">{step === 2 ? "12.3" : "12.4"} overs</span>
        </p>
        <span>{step !== 2 && <Mark key={step} ball={step === 1 ? four : one} />}</span>
      </div>
      <div className="row">
        {step === 1 ? (
          <button type="button" className="btn primary" onClick={() => add("Asha took back 12.4, four runs")}>
            It bounced twice. Take it back
          </button>
        ) : step === 2 ? (
          <button type="button" className="btn primary" onClick={() => add("Asha scored 12.4, one run")}>
            Score it as a single
          </button>
        ) : (
          <button type="button" className="btn quiet" onClick={() => setLog((l) => l.slice(0, 1))}>
            Start again
          </button>
        )}
      </div>
      <ol className="fix-log" aria-live="polite">
        {log.map((l) => (
          <li key={l.at}>
            <span className="num">{timeText(l.at)}</span>
            {l.text}
          </li>
        ))}
      </ol>
    </div>
  );
}
