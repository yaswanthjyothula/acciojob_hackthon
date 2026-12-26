import type { Ball } from "../../../shared/types.ts";

/** Where a batter's runs went, seen from above. The striker is near the bottom, facing up. Only recorded shots are drawn. */
export function Wheel({ balls }: { balls: Ball[] }) {
  const shots = balls.filter((b) => b.runsBat && b.shot.angle !== null);
  const x0 = 100;
  const y0 = 110;
  const R = 92;
  const end = (b: Ball) => {
    const a = (b.shot.angle! * Math.PI) / 180;
    const dx = Math.sin(a);
    const dy = -Math.cos(a);
    const h = (y0 - 100) * dy;
    const rope = -h + Math.sqrt(h * h + R * R - (y0 - 100) ** 2);
    const d =
      b.runsBat === 6 ? rope + 6 : b.runsBat === 4 ? rope : Math.min(rope - 4, ((b.shot.distance ?? 24) / 70) * R);
    return [x0 + dx * d, y0 + dy * d] as const;
  };
  const count = (n: number) => shots.filter((b) => (n === 1 ? b.runsBat < 4 : b.runsBat === n)).length;
  return (
    <figure className="wheel">
      <svg
        viewBox="0 0 200 200"
        role="img"
        aria-label={`Where the runs went: ${count(6)} sixes, ${count(4)} fours and ${count(1)} other scoring shots`}
      >
        <circle cx="100" cy="100" r="98" className="wheel-stand" />
        <circle cx="100" cy="100" r={R} className="wheel-grass" />
        <rect x="97" y="86" width="6" height="28" className="wheel-pitch" />
        {shots.map((b) => {
          const [x, y] = end(b);
          return (
            <line
              key={b.seq}
              x1={x0}
              y1={y0}
              x2={x}
              y2={y}
              className={b.runsBat === 6 ? "is-six" : b.runsBat === 4 ? "is-four" : ""}
            >
              <title>{`${b.overText}: ${b.runsBat}`}</title>
            </line>
          );
        })}
        <circle cx={x0} cy={y0} r="3" className="wheel-bat" />
      </svg>
      <figcaption>
        <span>
          <i className="is-six" />
          Six {count(6)}
        </span>
        <span>
          <i className="is-four" />
          Four {count(4)}
        </span>
        <span>
          <i />
          Run {count(1)}
        </span>
      </figcaption>
    </figure>
  );
}
