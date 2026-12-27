import { useEffect, useState } from "react";
import type { Ball, BatterRow, BowlerRow, InningsCard } from "../../../shared/types.ts";
import type { LiveState } from "../../lib/live.ts";
import { Mark, plural } from "../../ui/bits.tsx";
import { Sheet } from "../../ui/Sheet.tsx";
import { OverChart, Worm } from "./Charts.tsx";
import { Wheel } from "./Wheel.tsx";

/** The part of a match a scorecard is drawn from. A finished one brings the same four, without the live feed. */
export type CardOf = Pick<LiveState, "match" | "innings" | "balls" | "latest">;

const Tag = ({ b }: { b: BatterRow }) => (
  <>
    {b.captain && <abbr title="captain"> c</abbr>}
    {b.keeper && <abbr title="wicketkeeper"> wk</abbr>}
  </>
);

/** One player's innings or spell, with each shot on the ground. */
function Player({
  who,
  balls,
  onClose,
}: {
  who: { bat?: BatterRow; bowl?: BowlerRow };
  balls: Ball[];
  onClose(): void;
}) {
  const { bat, bowl } = who;
  const mine = balls.filter((b) => (bat ? b.batter.id === bat.id : b.bowler.id === bowl!.id));
  const dots = mine.filter((b) => !b.runs && !b.isWicket).length;
  const scored = mine.some((b) => b.runsBat);
  const marked = mine.filter((b) => b.shot.angle !== null && b.runsBat).length;
  // The demo's balls are kept for 36 hours. An older scorecard has the totals without them.
  const dotted: [string, number][] = mine.length ? [["Dot balls", dots]] : [];
  const facts: [string, string | number][] = bat
    ? [
        ["Runs", bat.runs],
        ["Balls", bat.balls],
        ["Strike rate", bat.strikeRate.toFixed(1)],
        ["Fours", bat.fours],
        ["Sixes", bat.sixes],
        ...dotted,
      ]
    : [
        ["Wickets", bowl!.wickets],
        ["Runs", bowl!.runs],
        ["Overs", bowl!.overs],
        ["Economy", bowl!.economy.toFixed(2)],
        ["Maidens", bowl!.maidens],
        ...dotted,
      ];
  return (
    <Sheet title={(bat ?? bowl)!.name} onClose={onClose}>
      {bat && <p className="muted">{bat.out ?? "Not out"}</p>}
      <dl className="facts-6">
        {facts.map(([k, v]) => (
          <div key={k}>
            <dt>{k}</dt>
            <dd className="num">{v}</dd>
          </div>
        ))}
      </dl>
      {bat &&
        scored &&
        (marked ? <Wheel balls={mine} /> : <p className="note">The scorer hasn't marked where these shots went.</p>)}
      <ol className="strip" aria-label={bat ? "Every ball faced" : "Every ball bowled"}>
        {mine.map((b) => (
          <li key={b.seq}>
            <Mark ball={b} />
          </li>
        ))}
      </ol>
    </Sheet>
  );
}

function Innings({ card, live }: { card: InningsCard; live: CardOf }) {
  const [who, setWho] = useState<{ bat?: BatterRow; bowl?: BowlerRow } | null>(null);
  const balls = live.balls.filter((b) => b.innings === card.innings);
  const b = live.latest;
  const now = !card.done && b?.innings === card.innings ? b : null;
  const fell = balls.filter((x) => x.isWicket);
  const since = balls.slice(balls.findLastIndex((x) => x.isWicket) + 1);
  const by = card.extrasBy;
  const extras = [
    [by.wides, "wide"],
    [by.noBalls, "no-ball"],
    [by.byes, "bye"],
    [by.legByes, "leg bye"],
  ]
    .filter(([n]) => n)
    .map(([n, w]) => plural(n as number, w as string))
    .join(", ");
  return (
    <>
      <p className="card-total">
        <span>{card.batting.name}</span>
        <b className="num">
          {card.score.runs}/{card.score.wickets}
        </b>
        <small className="num">
          {card.score.overs} overs at {card.score.runRate.toFixed(2)}
        </small>
      </p>
      <div className="scroll-x">
        <table className="card-table">
          <thead>
            <tr>
              <th>Batter</th>
              <th className="n">Runs</th>
              <th className="n">Balls</th>
              <th className="n">4s</th>
              <th className="n">6s</th>
              <th className="n">Rate</th>
            </tr>
          </thead>
          <tbody>
            {card.batters.map((r) => (
              <tr
                key={r.id}
                className={now && !r.out && (r.id === now.batter.id || r.id === now.nonStriker.id) ? "is-in" : ""}
              >
                <th scope="row">
                  <button type="button" onClick={() => setWho({ bat: r })}>
                    {r.name}
                    <Tag b={r} />
                  </button>
                  <small>{r.out ?? "not out"}</small>
                </th>
                <td className="n strong">{r.runs}</td>
                <td className="n">{r.balls}</td>
                <td className="n">{r.fours}</td>
                <td className="n">{r.sixes}</td>
                <td className="n">{r.strikeRate.toFixed(1)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <dl className="card-notes">
        <div>
          <dt>Extras</dt>
          <dd>
            {card.extras}
            {extras && ` (${extras})`}
          </dd>
        </div>
        {now && since.length > 0 && (
          <div>
            <dt>Together</dt>
            <dd>
              {plural(
                since.reduce((t, x) => t + x.runs, 0),
                "run",
              )}{" "}
              off {plural(since.filter((x) => x.legal).length, "ball")} since the last wicket
            </dd>
          </div>
        )}
        {card.yetToBat.length > 0 && (
          <div>
            <dt>{card.done ? "Did not bat" : "Still to bat"}</dt>
            <dd>{card.yetToBat.join(", ")}</dd>
          </div>
        )}
        {fell.length > 0 && (
          <div>
            <dt>Wickets fell</dt>
            <dd>
              {fell.map((x) => (
                <span key={x.seq} className="fell">
                  <b className="num">
                    {x.score.runs}/{x.score.wickets}
                  </b>{" "}
                  {x.out!.name}, {x.overText}
                </span>
              ))}
            </dd>
          </div>
        )}
      </dl>
      <div className="scroll-x">
        <table className="card-table">
          <thead>
            <tr>
              <th>Bowler</th>
              <th className="n">Overs</th>
              <th className="n not-tiny">Maid</th>
              <th className="n">Runs</th>
              <th className="n">Wkts</th>
              <th className="n">Econ</th>
            </tr>
          </thead>
          <tbody>
            {card.bowlers.map((r) => (
              <tr key={r.id} className={now?.bowler.id === r.id ? "is-in" : ""}>
                <th scope="row">
                  <button type="button" onClick={() => setWho({ bowl: r })}>
                    {r.name}
                  </button>
                </th>
                <td className="n">{r.overs}</td>
                <td className="n not-tiny">{r.maidens}</td>
                <td className="n">{r.runs}</td>
                <td className="n strong">{r.wickets}</td>
                <td className="n">{r.economy.toFixed(2)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <OverChart balls={balls} overs={live.match!.overs} />
      {who && <Player who={who} balls={balls} onClose={() => setWho(null)} />}
    </>
  );
}

export function CardPanel({ live }: { live: CardOf }) {
  const [pick, setPick] = useState<number | null>(null);
  const card = live.innings.find((c) => c.innings === pick) ?? live.innings.at(-1);
  useEffect(() => setPick(null), [live.match?.fixture, live.match?.innings]);
  return (
    <>
      <div className="panel-top">
        <h2>Scorecard</h2>
        {live.innings.length > 1 && (
          <div className="switch" role="group" aria-label="Innings">
            {live.innings.map((c) => (
              <button key={c.innings} type="button" aria-pressed={c === card} onClick={() => setPick(c.innings)}>
                {c.batting.short}
              </button>
            ))}
          </div>
        )}
      </div>
      {card ? (
        <>
          <Innings key={card.innings} card={card} live={live} />
          {live.innings.length > 1 && <Worm live={live} />}
        </>
      ) : (
        <p className="hint">The scorecard appears with the first ball.</p>
      )}
    </>
  );
}
