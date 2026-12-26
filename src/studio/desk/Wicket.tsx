import { useState } from "react";
import {
  canComeIn,
  outText,
  playerOf,
  side,
  WICKETS,
  type Desk,
  type Outcome,
  type WicketKind,
} from "../../../shared/desk.ts";
import { Sheet } from "../../ui/Sheet.tsx";
import { outcome, type Extra } from "./Pad.tsx";

const LABEL: Record<WicketKind, string> = {
  caught: "Caught",
  bowled: "Bowled",
  lbw: "LBW",
  "run out": "Run out",
  stumped: "Stumped",
  "hit wicket": "Hit wicket",
};
/** Why a batter can't be out this way off this ball, in the scorer's words. */
export function cannotBeOut(kind: WicketKind, extra: Extra | null, freeHit: boolean): string | null {
  if (kind === "run out") return null;
  if (freeHit) return "Not on a free hit";
  if (extra === "noball") return "Not off a no-ball";
  if (extra === "wide" && kind !== "stumped" && kind !== "hit wicket") return "Not off a wide";
  if (extra === "bye" || extra === "legbye") return "Not with byes";
  return null;
}

/** Asks only what this kind of wicket needs, and shows the line that will go in the book. */
export function Wicket({
  desk,
  extra,
  onClose,
  onDone,
}: {
  desk: Desk;
  extra: Extra | null;
  onClose(): void;
  onDone(o: Outcome): void;
}) {
  const fielders = side(desk, desk.bowling);
  const keeper = fielders.find((p) => p.keeper);
  const next = canComeIn(desk).filter((p) => p.id !== desk.striker && p.id !== desk.nonStriker);
  const [kind, setKind] = useState<WicketKind | null>(extra === "noball" || desk.freeHit ? "run out" : null);
  const [out, setOut] = useState<"striker" | "non_striker">("striker");
  const [runs, setRuns] = useState(extra === "bye" || extra === "legbye" ? 1 : 0);
  const [fielder, setFielder] = useState<string | null>(null);
  const [batter, setBatter] = useState<string | null>(
    next.find((p) => !desk.batters.some((b) => b.id === p.id))?.id ?? next[0]?.id ?? null,
  );
  const needsFielder = kind === "caught" || kind === "run out" || kind === "stumped";
  const who = fielder ?? (kind === "stumped" ? (keeper?.id ?? null) : null);
  const goneId = kind === "run out" && out === "non_striker" ? desk.nonStriker : desk.striker;
  const gone = desk.batters.find((b) => b.id === goneId);
  const name = (id: string | null) => playerOf(desk, id)?.name ?? "";
  const ready = kind && (!needsFielder || who);
  const line = ready ? outText(kind, name(desk.bowler), needsFielder ? name(who) : null, who === desk.bowler) : null;
  const order = [...fielders].sort(
    (a, b) =>
      Number(b.id === keeper?.id) - Number(a.id === keeper?.id) ||
      Number(b.id === desk.bowler) - Number(a.id === desk.bowler),
  );

  return (
    <Sheet title="Wicket" onClose={onClose}>
      <fieldset className="choose">
        <legend>How?</legend>
        <div className="tiles three">
          {WICKETS.map((k) => {
            const why = cannotBeOut(k, extra, desk.freeHit);
            return (
              <button
                key={k}
                type="button"
                className="tile"
                aria-pressed={kind === k}
                disabled={!!why}
                onClick={() => {
                  setKind(k);
                  setFielder(null);
                }}
              >
                <strong>{LABEL[k]}</strong>
                {why && <small>{why}</small>}
              </button>
            );
          })}
        </div>
      </fieldset>
      {kind === "run out" && (
        <>
          <fieldset className="choose">
            <legend>Who is out?</legend>
            <div className="tiles two">
              {(["striker", "non_striker"] as const).map((o) => (
                <button key={o} type="button" className="tile" aria-pressed={out === o} onClick={() => setOut(o)}>
                  <strong>{name(o === "striker" ? desk.striker : desk.nonStriker)}</strong>
                  <small>{o === "striker" ? "Was facing" : "At the bowler's end"}</small>
                </button>
              ))}
            </div>
          </fieldset>
          <fieldset className="choose">
            <legend>
              Runs completed before the run out
              {extra === "bye" ? ", as byes" : extra === "legbye" ? ", as leg byes" : ""}
            </legend>
            <div className="chips">
              {(extra === "bye" || extra === "legbye" ? [1, 2, 3, 4] : [0, 1, 2, 3, 4]).map((n) => (
                <button key={n} type="button" className="chip" aria-pressed={runs === n} onClick={() => setRuns(n)}>
                  {n}
                </button>
              ))}
            </div>
          </fieldset>
        </>
      )}
      {needsFielder && (
        <fieldset className="choose">
          <legend>
            {kind === "caught"
              ? "Who took the catch?"
              : kind === "stumped"
                ? "Who did the stumping?"
                : "Who ran them out?"}
          </legend>
          <div className="chips">
            {order.map((p) => (
              <button
                key={p.id}
                type="button"
                className="chip"
                aria-pressed={who === p.id}
                onClick={() => setFielder(p.id)}
              >
                {p.name}
                {p.id === keeper?.id ? <small>keeper</small> : p.id === desk.bowler ? <small>bowler</small> : null}
              </button>
            ))}
          </div>
        </fieldset>
      )}
      {kind &&
        (next.length ? (
          <fieldset className="choose">
            <legend>Who comes in?</legend>
            <div className="chips">
              {next.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  className="chip"
                  aria-pressed={batter === p.id}
                  onClick={() => setBatter(p.id)}
                >
                  {p.name}
                  {desk.batters.some((b) => b.id === p.id) && <small>was hurt</small>}
                </button>
              ))}
            </div>
          </fieldset>
        ) : (
          <p className="hint">Nobody is left to bat, so this ends the innings.</p>
        ))}
      <div className="sheet-foot">
        <p className="book-line" aria-live="polite">
          {line && gone ? (
            <>
              <strong>{name(goneId)}</strong> {line}{" "}
              <span className="num">
                {gone.runs + (kind === "run out" && goneId === desk.striker && !extra ? runs : 0)} (
                {gone.balls + (goneId === desk.striker && extra !== "wide" ? 1 : 0)})
              </span>
            </>
          ) : (
            "Choose what happened."
          )}
        </p>
        <button
          type="button"
          className="btn danger big"
          disabled={!ready}
          onClick={() =>
            onDone({
              ...(kind === "run out" ? outcome(runs, extra) : outcome(0, extra)),
              wicket: kind!,
              ...(kind === "run out" ? { out } : {}),
              ...(needsFielder ? { fielder: who! } : {}),
              ...(batter ? { nextBatter: batter } : {}),
            })
          }
        >
          Record the wicket
        </button>
      </div>
    </Sheet>
  );
}
