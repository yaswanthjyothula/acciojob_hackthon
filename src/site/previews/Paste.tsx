import { useMemo, useState } from "react";
import { parseRoster } from "../../../shared/roster.ts";
import { plural } from "../../ui/bits.tsx";

const SAMPLE =
  "1. Rohan Das (c)\n2. Imran Sheikh - wk\n3) Vikram Nair (all rounder, spin)\n* Kabir Anand, fast bowler\nDev Malik batter";
const ROLE = { bat: "Batter", wk: "Keeper", ar: "All-rounder", bowl: "Bowler" } as const;

/** The same reader Studio uses for a pasted team list. */
export function Paste() {
  const [text, setText] = useState(SAMPLE);
  const list = useMemo(() => parseRoster(text), [text]);
  return (
    <div className="screen paste">
      <label className="field">
        Paste a team list
        <textarea rows={6} value={text} onChange={(e) => setText(e.target.value)} spellCheck={false} />
      </label>
      <div aria-live="polite">
        <p className="label">{plural(list.length, "player")} found</p>
        <ol>
          {list.map((p) => (
            <li key={p.name}>
              <strong>{p.name}</strong>
              <small>
                {ROLE[p.role]}
                {p.style ? `, ${p.style}` : ""}
              </small>
            </li>
          ))}
        </ol>
      </div>
    </div>
  );
}
