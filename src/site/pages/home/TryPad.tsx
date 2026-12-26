import { useMemo, useRef, useState } from "react";
import "../../../styles/pad.css";
import { ballWords, oversText } from "../../../../shared/cricket.ts";
import {
  cannotBowl,
  play,
  preview,
  Refused,
  side,
  type Desk,
  type DeskBall,
  type Outcome,
} from "../../../../shared/desk.ts";
import { toast } from "../../../lib/hooks.ts";
import type { LiveState } from "../../../lib/live.ts";
import { Pad, type Extra } from "../../../studio/desk/Pad.tsx";
import { ScoreStrip } from "../../../studio/desk/ScoreStrip.tsx";
import { Wicket } from "../../../studio/desk/Wicket.tsx";
import { Crest, Link, Mark, OverStrip } from "../../../ui/bits.tsx";

/** A match that exists only in this tab: the demo's two sides, first ball still to come. */
function newMatch(live: LiveState): Desk | null {
  const m = live.match;
  const bat = m && live.squads[m.batting.id];
  const bowl = m && live.squads[m.bowling.id];
  if (!m || !bat || !bowl || bat.length < 2 || bowl.length < 2) return null;
  const at = { runs: 0, balls: 0, fours: 0, sixes: 0, out: null, outKind: null };
  return {
    id: "try",
    title: "Try it",
    venue: "",
    mode: "manual",
    practice: true,
    startsAt: null,
    archived: false,
    overs: 20,
    bowlerLimit: 4,
    revised: false,
    phase: "live",
    seq: 0,
    result: null,
    canReopen: false,
    home: m.batting.id,
    away: m.bowling.id,
    toss: null,
    innings: 1,
    batting: m.batting.id,
    bowling: m.bowling.id,
    striker: bat[0]!.id,
    nonStriker: bat[1]!.id,
    bowler: bowl.at(-1)!.id,
    lastBowler: null,
    freeHit: false,
    over: { no: 0, legal: 0, runs: 0, open: false },
    score: { runs: 0, wickets: 0, legalBalls: 0, extras: 0, target: null },
    first: null,
    teams: { [m.batting.id]: m.batting, [m.bowling.id]: m.bowling },
    squads: live.squads,
    batters: [
      { id: bat[0]!.id, ...at },
      { id: bat[1]!.id, ...at },
    ],
    bowlers: [],
    balls: [],
  };
}
const says = (b: DeskBall) => {
  const w = b.isWicket ? `${b.out!.name} is out, ${b.wicketKind}` : ballWords(b);
  return `${b.bowler.name} to ${b.batter.name}. ${w[0]!.toUpperCase()}${w.slice(1)}.`;
};

/** The scoring pad from Studio, running the same rules, next to what a fan would see. */
export default function TryPad({ live }: { live: LiveState }) {
  const first = useRef<Desk | null>(null);
  first.current ??= newMatch(live);
  const [past, setPast] = useState<Desk[]>([]);
  const [out, setOut] = useState<{ extra: Extra | null } | null>(null);
  const desk = past.at(-1) ?? first.current;
  const last = desk?.balls.at(-1);
  const over = useMemo(() => desk?.balls ?? [], [desk]);
  if (!desk)
    return (
      <p className="empty">
        {live.status === "offline"
          ? "The pad needs the team lists. Come back when you're online."
          : "Laying out the pad."}
      </p>
    );

  const move = (fn: () => Desk | null) => {
    try {
      const d = fn();
      if (d) setPast((p) => [...p, d].slice(-60));
    } catch (e) {
      if (e instanceof Refused) toast(e.message, "bad");
      else throw e;
    }
  };
  // Studio asks who bowls next. Here the next one is chosen for you.
  const ball = (o: Outcome) =>
    move(() => {
      const d =
        desk.over.open || desk.bowler
          ? desk
          : {
              ...desk,
              bowler: side(desk, desk.bowling)
                .toReversed()
                .find((p) => !cannotBowl(desk, p.id))!.id,
            };
      return play(d, o);
    });
  const t = desk.teams[desk.batting!]!;
  return (
    <div className="try-grid">
      <div className="try-pad">
        <ScoreStrip desk={desk} />
        <div className="this-over">
          <p>
            <b>Over {desk.over.open ? desk.over.no : desk.over.no + 1}</b>
            <span className="num">{desk.over.open ? desk.over.runs : 0} runs</span>
          </p>
          <OverStrip balls={desk.over.open || !last ? over : over.filter((b) => b.over === last.over)} />
        </div>
        <Pad
          desk={desk}
          paused={desk.phase !== "live"}
          undoes={last ? `takes back ${last.overText}` : null}
          onBall={(p) => p.kind === "ball" && ball(p.ball)}
          onWicket={(extra) => setOut({ extra })}
          onUndo={() => setPast((p) => p.slice(0, -1))}
          onSwap={() => move(() => preview(desk, { kind: "swap", id: "", after: desk.seq }))}
        />
      </div>
      <figure className="phone">
        <div className="phone-screen" aria-live="polite">
          <p className="phone-team">
            <Crest team={t} size="small" />
            {t.name}
          </p>
          <p className="phone-score num">
            <b key={desk.seq}>
              {desk.score.runs}/{desk.score.wickets}
            </b>
            <span>{oversText(desk.score.legalBalls)} overs</span>
          </p>
          <ol>
            {desk.balls
              .slice(-4)
              .reverse()
              .map((b) => (
                <li key={b.seq}>
                  <Mark ball={b} />
                  <span>{says(b)}</span>
                </li>
              ))}
          </ol>
          {!last && <p className="hint">Waiting for the first ball.</p>}
        </div>
        <figcaption>
          What every fan sees.{" "}
          <Link className="link" href="/signup">
            Score a real match
          </Link>
        </figcaption>
      </figure>
      {out && (
        <Wicket
          desk={
            desk.over.open || desk.bowler
              ? desk
              : {
                  ...desk,
                  bowler: side(desk, desk.bowling)
                    .toReversed()
                    .find((p) => !cannotBowl(desk, p.id))!.id,
                }
          }
          extra={out.extra}
          onClose={() => setOut(null)}
          onDone={(o) => {
            setOut(null);
            ball(o);
          }}
        />
      )}
    </div>
  );
}
