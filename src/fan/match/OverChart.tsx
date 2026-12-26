import { useState } from "react";
import type { Ball } from "../../../shared/types.ts";

/** Runs per over for one innings. One series, so one colour and no legend; a dot marks each wicket. */
export function OverChart({ balls, overs }: { balls: Ball[]; overs: number }) {
  const [at, setAt] = useState<number | null>(null);
  const rows = Array.from({ length: overs }, (_, i) => ({ over: i + 1, runs: 0, wickets: 0, bowler: "" }));
  for (const b of balls) { const r = rows[b.over - 1]; if (r) { r.runs += b.runs; r.wickets += Number(b.isWicket); r.bowler = b.bowler.name; } }
  const played = rows.filter((r) => r.bowler);
  if (!played.length) return <p className="hint">The chart starts with the first over.</p>;
  const W = 400, H = 150, base = 126, top = 22, max = Math.max(12, ...rows.map((r) => r.runs)), step = W / overs, bar = Math.min(14, step - 4);
  const y = (n: number) => base - (n / max) * (base - top);
  const best = played.reduce((a, b) => (b.runs > a.runs ? b : a));
  const show = at === null ? null : rows[at]!;
  return (
    <figure className="chart">
      <figcaption>Runs in each over <span className="key"><i /> wicket</span></figcaption>
      <div className="plot" onMouseLeave={() => setAt(null)}>
        <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Runs in each over. The biggest was over ${best.over} with ${best.runs}.`}>
          {[0, 6, 12, 18, 24].filter((n) => n <= max).map((n) => <g key={n}><line x1="0" x2={W} y1={y(n)} y2={y(n)} className="grid" />{n > 0 && <text x="0" y={y(n) - 3} className="tick">{n}</text>}</g>)}
          {rows.map((r, i) => {
            const x = i * step + (step - bar) / 2, h = base - y(r.runs), k = Math.min(4, h, bar / 2);
            return (
              <g key={r.over} className={at === i ? "on" : ""}>
                {r.runs > 0 && <path className="bar" d={`M${x} ${base}V${y(r.runs) + k}q0 ${-k} ${k} ${-k}h${bar - 2 * k}q${k} 0 ${k} ${k}V${base}z`} />}
                {Array.from({ length: r.wickets }, (_, n) => <circle key={n} className="fell" cx={x + bar / 2} cy={y(r.runs) - 7 - n * 10 - (r === best ? 12 : 0)} r="4" />)}
                {r === best && <text className="value" x={x + bar / 2} y={y(r.runs) - 5} textAnchor="middle">{r.runs}</text>}
                {(r.over === 1 || r.over % 5 === 0) && <text className="tick" x={x + bar / 2} y={H - 8} textAnchor="middle">{r.over}</text>}
                <rect x={i * step} y="0" width={step} height={H} fill="transparent" onMouseEnter={() => setAt(i)} onClick={() => setAt(i)} />
              </g>
            );
          })}
        </svg>
        {show?.bowler && <p className="tip" style={{ left: `${Math.min(82, Math.max(18, ((at! + 0.5) / overs) * 100))}%` }}><strong>{show.runs} {show.runs === 1 ? "run" : "runs"}{show.wickets ? `, ${show.wickets} out` : ""}</strong>Over {show.over}, {show.bowler}</p>}
      </div>
      <details><summary>Show as a table</summary>
        <table><thead><tr><th>Over</th><th>Bowler</th><th className="n">Runs</th><th className="n">Wickets</th></tr></thead>
          <tbody>{played.map((r) => <tr key={r.over}><td>{r.over}</td><td>{r.bowler}</td><td className="n">{r.runs}</td><td className="n">{r.wickets}</td></tr>)}</tbody></table>
      </details>
    </figure>
  );
}
