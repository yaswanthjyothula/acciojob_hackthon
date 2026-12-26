import { cannotBowl, side, type Desk } from "../../../shared/desk.ts";
import { oversText, runRate } from "../../../shared/cricket.ts";
import { plural } from "../../ui/bits.tsx";

/** Whoever bowled the over before last usually carries on, so they come first. */
export function suggested(d: Desk): string | null {
  const before = d.balls.findLast((b) => b.over === d.over.no - 1)?.bowler.id;
  return before && !cannotBowl(d, before) ? before : null;
}

/** Takes the pad's place between overs. Bowlers who can't bowl stay in the list, with the reason. */
export function Bowlers({ desk, onPick, onClose }: { desk: Desk; onPick(id: string): void; onClose?(): void }) {
  const first = suggested(desk);
  const rank = (role: string) => ["bowl", "ar", "bat", "wk"].indexOf(role);
  const list = side(desk, desk.bowling)
    .map((p) => ({ p, f: desk.bowlers.find((b) => b.id === p.id), why: cannotBowl(desk, p.id) }))
    .sort(
      (a, b) =>
        Number(!!a.why) - Number(!!b.why) ||
        Number(b.p.id === first) - Number(a.p.id === first) ||
        Number(!!b.f) - Number(!!a.f) ||
        rank(a.p.role) - rank(b.p.role),
    );
  return (
    <section className="bowlers" aria-labelledby="who-bowls">
      <div className="row">
        <h2 id="who-bowls">Who bowls over {desk.over.no + 1}?</h2>
        {onClose && (
          <button className="btn plain small" onClick={onClose}>
            Keep the same
          </button>
        )}
      </div>
      <ul>
        {list.map(({ p, f, why }) => (
          <li key={p.id}>
            <button disabled={!!why} onClick={() => onPick(p.id)}>
              <strong>
                {p.name}
                {p.id === first && <span className="badge kit">Next in the spell</span>}
              </strong>
              <span className="num">
                {f ? (
                  <>
                    {oversText(f.legalBalls)}-{f.maidens}-{f.runs}-<b>{f.wickets}</b>{" "}
                    <small>{runRate(f.runs, f.legalBalls).toFixed(1)} an over</small>
                  </>
                ) : (
                  <small>{p.style === "spin" ? "Spin" : p.style === "pace" ? "Pace" : "Hasn't bowled"}</small>
                )}
              </span>
              <small>{why ?? `${plural(desk.bowlerLimit - Math.floor((f?.legalBalls ?? 0) / 6), "over")} left`}</small>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
