import { useState, type PointerEvent, type ReactNode } from "react";
import "../../styles/chart.css";
import type { Ball } from "../../../shared/types.ts";
import type { LiveState } from "../../lib/live.ts";
import { plural } from "../../ui/bits.tsx";

const W = 400;
const L = 26;
/** Round numbers for the axis: about four lines whatever the score. */
const ticks = (max: number, step = [2, 5, 10, 20, 25, 50, 100].find((s) => max / s <= 4) ?? 100) =>
  Array.from({ length: Math.floor(max / step) }, (_, i) => (i + 1) * step);

function Figure({
  title,
  tip,
  at,
  children,
  table,
}: {
  title: ReactNode;
  tip: ReactNode;
  at: number | null;
  children: ReactNode;
  table: ReactNode;
}) {
  return (
    <figure className="chart">
      <figcaption>{title}</figcaption>
      <div className="plot">
        {children}
        {tip && at !== null && (
          <p className="tip" style={{ left: `${Math.min(80, Math.max(20, at * 100))}%` }}>
            {tip}
          </p>
        )}
      </div>
      <details className="fold">
        <summary>Show as a table</summary>
        <div className="scroll-x">{table}</div>
      </details>
    </figure>
  );
}

/** Runs in each over of one innings. One series, so one colour and no legend. A pink dot is a wicket. */
export function OverChart({ balls, overs }: { balls: Ball[]; overs: number }) {
  const [on, setOn] = useState<number | null>(null);
  const rows = Array.from({ length: overs }, (_, i) => ({ over: i + 1, runs: 0, wickets: 0, bowler: "" }));
  for (const b of balls) {
    const r = rows[b.over - 1];
    if (r) {
      r.runs += b.runs;
      r.wickets += Number(b.isWicket);
      r.bowler = b.bowler.name;
    }
  }
  const played = rows.filter((r) => r.bowler);
  if (!played.length) return null;
  const H = 150;
  const base = 126;
  const top = 24;
  const max = Math.max(10, ...rows.map((r) => r.runs));
  const step = (W - L) / overs;
  const bar = Math.min(15, step - 2);
  const y = (n: number) => base - (n / max) * (base - top);
  const best = played.reduce((a, b) => (b.runs > a.runs ? b : a));
  const show = on === null ? null : rows[on]!;
  const point = (e: PointerEvent<SVGSVGElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const i = Math.floor((((e.clientX - r.left) / r.width) * W - L) / step);
    setOn(rows[i]?.bowler ? i : null);
  };
  return (
    <Figure
      title={
        <>
          Runs in each over
          <span className="chart-key">
            <i className="key-dot" />
            wicket
          </span>
        </>
      }
      at={on === null ? null : (L + (on + 0.5) * step) / W}
      tip={
        show && (
          <>
            <strong>
              {plural(show.runs, "run")}
              {show.wickets ? `, ${plural(show.wickets, "wicket")}` : ""}
            </strong>
            Over {show.over}, {show.bowler}
          </>
        )
      }
      table={
        <table>
          <thead>
            <tr>
              <th>Over</th>
              <th>Bowler</th>
              <th className="n">Runs</th>
              <th className="n">Wickets</th>
            </tr>
          </thead>
          <tbody>
            {played.map((r) => (
              <tr key={r.over}>
                <td>{r.over}</td>
                <td>{r.bowler}</td>
                <td className="n">{r.runs}</td>
                <td className="n">{r.wickets}</td>
              </tr>
            ))}
          </tbody>
        </table>
      }
    >
      <svg
        viewBox={`0 0 ${W} ${H}`}
        role="img"
        aria-label={`Runs in each over. The biggest was over ${best.over} with ${best.runs}.`}
        onPointerMove={point}
        onPointerDown={point}
        onPointerLeave={() => setOn(null)}
      >
        {ticks(max).map((n) => (
          <g key={n}>
            <line x1={L} x2={W} y1={y(n)} y2={y(n)} className="grid" />
            <text x={L - 7} y={y(n) + 4} className="tick" textAnchor="end">
              {n}
            </text>
          </g>
        ))}
        <line x1={L} x2={W} y1={base} y2={base} className="axis" />
        {rows.map((r, i) => {
          const x = L + i * step + (step - bar) / 2;
          const h = base - y(r.runs);
          const k = Math.min(4, h, bar / 2);
          return (
            <g key={r.over} className={on !== null && on !== i ? "is-dim" : ""}>
              {r.runs > 0 && (
                <path
                  className="bar"
                  d={`M${x} ${base}V${y(r.runs) + k}q0 ${-k} ${k} ${-k}h${bar - 2 * k}q${k} 0 ${k} ${k}V${base}z`}
                />
              )}
              {Array.from({ length: r.wickets }, (_, n) => (
                <circle key={n} className="key-dot" cx={x + bar / 2} cy={y(r.runs) - 8 - n * 10} r="4" />
              ))}
              {(r.over === 1 || r.over % 5 === 0) && (
                <text className="tick" x={x + bar / 2} y={H - 8} textAnchor="middle">
                  {r.over}
                </text>
              )}
            </g>
          );
        })}
      </svg>
    </Figure>
  );
}

/** Both innings as running totals. The innings being played is the solid line in the kit colour; the one to beat is dashed. */
export function Worm({ live }: { live: Pick<LiveState, "match" | "innings" | "balls"> }) {
  const [on, setOn] = useState<number | null>(null);
  const overs = live.match!.overs;
  const lines = live.innings.map((c) => {
    const balls = live.balls.filter((b) => b.innings === c.innings);
    const at = [{ runs: 0, wickets: 0 }];
    for (let o = 1; o <= overs; o++) {
      const last = balls.findLast((b) => b.over === o);
      if (!last) break;
      at.push({ runs: last.score.runs, wickets: last.score.wickets });
    }
    return { team: c.batting, balls, at, now: c === live.innings.at(-1), end: c.score };
  });
  const [first, second] = lines;
  if (!first || !second || first.at.length < 2) return null;
  const H = 190;
  const base = 164;
  const top = 16;
  const max = Math.max(40, first.end.runs, second.end.runs);
  const x = (balls: number) => L + (balls / (overs * 6)) * (W - L - 34);
  const y = (n: number) => base - (n / max) * (base - top);
  const path = (balls: Ball[]) =>
    `M${x(0)} ${base}` +
    balls.map((b) => `L${x(b.score.legalBalls).toFixed(1)} ${y(b.score.runs).toFixed(1)}`).join("");
  const point = (e: PointerEvent<SVGSVGElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const o = Math.round(((((e.clientX - r.left) / r.width) * W - L) / (W - L - 34)) * overs);
    setOn(o >= 1 && o <= overs ? o : null);
  };
  const said = (l: typeof first) => {
    const p = on === null ? undefined : l.at[on];
    return p ? (
      <span key={l.team.id}>
        {l.team.short} {p.runs}/{p.wickets}
      </span>
    ) : null;
  };
  return (
    <Figure
      title="How the innings compare"
      at={on === null ? null : x(on * 6) / W}
      tip={
        on !== null &&
        first.at[on] && (
          <>
            <strong>After {plural(on, "over")}</strong>
            {lines.map(said)}
          </>
        )
      }
      table={
        <table>
          <thead>
            <tr>
              <th>Over</th>
              {lines.map((l) => (
                <th key={l.team.id} className="n">
                  {l.team.short}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {first.at.slice(1).map((_, i) => (
              <tr key={i}>
                <td>{i + 1}</td>
                {lines.map((l) => (
                  <td key={l.team.id} className="n">
                    {l.at[i + 1] ? `${l.at[i + 1]!.runs}/${l.at[i + 1]!.wickets}` : ""}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      }
    >
      <svg
        viewBox={`0 0 ${W} ${H}`}
        role="img"
        aria-label={`${first.team.name} made ${first.end.runs}. ${second.team.name} have ${second.end.runs} so far.`}
        onPointerMove={point}
        onPointerDown={point}
        onPointerLeave={() => setOn(null)}
      >
        {ticks(max).map((n) => (
          <g key={n}>
            <line x1={L} x2={W} y1={y(n)} y2={y(n)} className="grid" />
            <text x={L - 7} y={y(n) + 4} className="tick" textAnchor="end">
              {n}
            </text>
          </g>
        ))}
        <line x1={L} x2={W} y1={base} y2={base} className="axis" />
        {[5, 10, 15, 20]
          .filter((o) => o <= overs)
          .map((o) => (
            <text key={o} x={x(o * 6)} y={H - 8} className="tick" textAnchor="middle">
              {o}
            </text>
          ))}
        {on !== null && <line x1={x(on * 6)} x2={x(on * 6)} y1={top} y2={base} className="cross" />}
        {lines.map((l) => (
          <g key={l.team.id} className={l === second ? "worm-now" : "worm-first"}>
            <path d={path(l.balls)} />
            {l.balls
              .filter((b) => b.isWicket)
              .map((b) => (
                <circle key={b.seq} cx={x(b.score.legalBalls)} cy={y(b.score.runs)} r="4" className="key-dot" />
              ))}
            <text
              x={x(l.end.legalBalls) + 7}
              y={
                y(l.end.runs) +
                (l === first &&
                Math.abs(y(first.end.runs) - y(second.end.runs)) < 12 &&
                first.end.legalBalls - second.end.legalBalls < 12
                  ? -6
                  : 4)
              }
            >
              {l.team.short}
            </text>
          </g>
        ))}
      </svg>
    </Figure>
  );
}
