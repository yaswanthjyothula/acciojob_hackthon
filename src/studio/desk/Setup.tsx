import { useEffect, useState } from "react";
import { side, type Desk } from "../../../shared/desk.ts";
import type { DeskReply, StudioTeam } from "../../../shared/studio.ts";
import type { SquadPlayer } from "../../../shared/types.ts";
import { api } from "../../lib/api.ts";
import { toast, useLoad } from "../../lib/hooks.ts";
import { Bones, Crest, inKit, plural } from "../../ui/bits.tsx";
import { Icon } from "../../ui/icons.tsx";
import type { DeskStore, Press } from "./store.ts";

export const ROLE = { bat: "Batter", wk: "Keeper", ar: "All-rounder", bowl: "Bowler" } as const;
const SIDE = 11;

/** Who plays, in batting order, with a captain and a keeper. */
function PickSide({ desk, team, squad, store }: { desk: Desk; team: string; squad: SquadPlayer[]; store: DeskStore }) {
  const now = side(desk, team);
  const t = desk.teams[team]!;
  const [order, setOrder] = useState(() => now.map((p) => p.id));
  const [captain, setCaptain] = useState(now.find((p) => p.captain)?.id ?? "");
  const [keeper, setKeeper] = useState(now.find((p) => p.keeper)?.id ?? "");
  const [busy, setBusy] = useState(false);
  const saved =
    now.map((p) => p.id).join() + (now.find((p) => p.captain)?.id ?? "") + (now.find((p) => p.keeper)?.id ?? "");
  const changed =
    order.join() + (order.includes(captain) ? captain : "") + (order.includes(keeper) ? keeper : "") !== saved;
  const move = (id: string, by: number) =>
    setOrder((o) => {
      const i = o.indexOf(id);
      const j = i + by;
      if (j < 0 || j >= o.length) return o;
      const n = [...o];
      [n[i], n[j]] = [n[j]!, n[i]!];
      return n;
    });
  const byId = new Map(squad.map((p) => [p.id, p]));
  const bench = squad.filter((p) => !order.includes(p.id));

  async function save() {
    setBusy(true);
    const no = await store.change(() =>
      api<DeskReply>("PUT", `/studio/matches/${desk.id}/lineup`, {
        team,
        players: order,
        captain: order.includes(captain) ? captain : "",
        keeper: order.includes(keeper) ? keeper : "",
      }),
    );
    setBusy(false);
    toast(no ?? `${t.name} saved.`, no ? "bad" : "good");
  }
  return (
    <section className="side" style={inKit(t.colour)} aria-label={t.name}>
      <header>
        <Crest team={t} />
        <div>
          <h3>{t.name}</h3>
          <p className="hint">
            {order.length} of {Math.min(SIDE, squad.length)} picked, in batting order
          </p>
        </div>
      </header>
      <ol>
        {order.map((id, i) => {
          const p = byId.get(id);
          return (
            p && (
              <li key={id}>
                <span className="num pos">{i + 1}</span>
                <span className="who">
                  {p.name}
                  <small>{ROLE[p.role]}</small>
                </span>
                <button
                  type="button"
                  className="tag"
                  aria-pressed={captain === id}
                  title="Captain"
                  aria-label={`${p.name} is captain`}
                  onClick={() => setCaptain(captain === id ? "" : id)}
                >
                  C
                </button>
                <button
                  type="button"
                  className="tag"
                  aria-pressed={keeper === id}
                  title="Wicketkeeper"
                  aria-label={`${p.name} keeps wicket`}
                  onClick={() => setKeeper(keeper === id ? "" : id)}
                >
                  WK
                </button>
                <span className="arrows">
                  <button type="button" aria-label={`Move ${p.name} up`} disabled={!i} onClick={() => move(id, -1)}>
                    <Icon name="down" />
                  </button>
                  <button
                    type="button"
                    aria-label={`Move ${p.name} down`}
                    disabled={i === order.length - 1}
                    onClick={() => move(id, 1)}
                  >
                    <Icon name="down" />
                  </button>
                </span>
                <button
                  type="button"
                  className="icon-btn"
                  aria-label={`Leave out ${p.name}`}
                  disabled={order.length <= 2}
                  onClick={() => setOrder(order.filter((x) => x !== id))}
                >
                  <Icon name="close" />
                </button>
              </li>
            )
          );
        })}
      </ol>
      {!!bench.length && (
        <div className="bench">
          <p className="label">On the bench</p>
          <div className="chips">
            {bench.map((p) => (
              <button
                key={p.id}
                type="button"
                className="chip"
                disabled={order.length >= SIDE}
                onClick={() => setOrder([...order, p.id])}
              >
                <Icon name="plus" />
                {p.name}
              </button>
            ))}
          </div>
        </div>
      )}
      {changed && (
        <button type="button" className="btn primary block" disabled={busy} onClick={() => void save()}>
          {busy ? "Saving" : `Save ${t.short}'s side`}
        </button>
      )}
    </section>
  );
}

/** Two batters and a bowler. The same step opens both innings. */
export function Openers({ desk, press, back }: { desk: Desk; press(p: Press): Promise<boolean>; back?(): void }) {
  const chasing = desk.phase === "innings_over";
  const first =
    desk.toss && ((desk.toss.choice === "bat") === (desk.toss.winner === desk.home) ? desk.home : desk.away);
  const batId = chasing ? desk.bowling! : first!;
  const bowlId = batId === desk.home ? desk.away : desk.home;
  const bats = side(desk, batId);
  const bowls = side(desk, bowlId);
  const t = desk.teams[batId]!;
  const b = desk.teams[bowlId]!;
  const [striker, setStriker] = useState(bats[0]?.id ?? "");
  const [other, setOther] = useState(bats[1]?.id ?? "");
  const [bowler, setBowler] = useState(bowls.find((p) => p.role === "bowl")?.id ?? bowls.at(-1)?.id ?? "");
  const [busy, setBusy] = useState(false);
  const pick = (id: string) => {
    if (id === striker) return setStriker("");
    if (id === other) return setOther("");
    if (!striker) setStriker(id);
    else setOther(id);
  };
  const order = [...bowls].sort(
    (x, y) => ["bowl", "ar", "bat", "wk"].indexOf(x.role) - ["bowl", "ar", "bat", "wk"].indexOf(y.role),
  );
  return (
    <section className="openers">
      <fieldset className="choose" style={inKit(t.colour)}>
        <legend>Who opens for {t.name}?</legend>
        <div className="chips">
          {bats.map((p) => (
            <button
              key={p.id}
              type="button"
              className="chip"
              aria-pressed={p.id === striker || p.id === other}
              onClick={() => pick(p.id)}
            >
              {p.name}
              {p.id === striker ? <small>faces first</small> : p.id === other ? <small>other end</small> : null}
            </button>
          ))}
        </div>
        <button
          type="button"
          className="btn plain small"
          disabled={!striker || !other}
          onClick={() => {
            setStriker(other);
            setOther(striker);
          }}
        >
          <Icon name="swap" />
          Swap who faces first
        </button>
      </fieldset>
      <fieldset className="choose" style={inKit(b.colour)}>
        <legend>Who bowls the first over for {b.name}?</legend>
        <div className="chips">
          {order.map((p) => (
            <button
              key={p.id}
              type="button"
              className="chip"
              aria-pressed={p.id === bowler}
              onClick={() => setBowler(p.id)}
            >
              {p.name}
              {p.style && <small>{p.style}</small>}
            </button>
          ))}
        </div>
      </fieldset>
      <div className="sheet-foot">
        {back && (
          <button type="button" className="btn quiet" onClick={back}>
            Back
          </button>
        )}
        <button
          type="button"
          className="btn primary big"
          disabled={!striker || !other || !bowler || busy}
          onClick={async () => {
            setBusy(true);
            await press({ kind: "start", striker, nonStriker: other, bowler });
            setBusy(false);
          }}
        >
          {chasing ? "Start the chase" : "Start the match"}
        </button>
      </div>
    </section>
  );
}

/** Before the first ball: the sides, the toss, the openers. */
export function Setup({ desk, store, press }: { desk: Desk; store: DeskStore; press(p: Press): Promise<boolean> }) {
  const { data } = useLoad<{ teams: StudioTeam[] }>("/studio/teams");
  const [step, setStep] = useState(desk.toss ? 2 : 0);
  const [winner, setWinner] = useState(desk.toss?.winner ?? "");
  const [choice, setChoice] = useState<"bat" | "bowl" | "">(desk.toss?.choice ?? "");
  useEffect(() => {
    scrollTo({ top: 0 });
  }, [step]);
  const steps = ["Sides", "Toss", "Openers"];
  const thin = [desk.home, desk.away].find((t) => side(desk, t).length < 2);
  return (
    <div className="setup">
      <ol className="steps">
        {steps.map((s, i) => (
          <li key={s} aria-current={i === step ? "step" : undefined} className={i < step ? "past" : ""}>
            <button type="button" disabled={i === 2 && !desk.toss} onClick={() => setStep(i)}>
              <b>{i < step ? <Icon name="check" /> : i + 1}</b>
              {s}
            </button>
          </li>
        ))}
      </ol>
      {step === 0 && (
        <>
          <h1>Who is playing?</h1>
          <p className="muted">
            Everyone listed bats, in this order. Change it now if the captain has: once the match starts, the sides are
            fixed.
          </p>
          {data ? (
            <div className="sides">
              {[desk.home, desk.away].map((t) => (
                <PickSide
                  key={t}
                  desk={desk}
                  team={t}
                  squad={data.teams.find((x) => x.id === t)?.players ?? side(desk, t)}
                  store={store}
                />
              ))}
            </div>
          ) : (
            <Bones />
          )}
          <div className="sheet-foot">
            <button type="button" className="btn primary big" disabled={!!thin} onClick={() => setStep(1)}>
              Sides are right, on to the toss
            </button>
          </div>
        </>
      )}
      {step === 1 && (
        <>
          <h1>Who won the toss?</h1>
          <div className="tiles two">
            {[desk.home, desk.away].map((t) => (
              <button
                key={t}
                type="button"
                className="tile team"
                style={inKit(desk.teams[t]!.colour)}
                aria-pressed={winner === t}
                onClick={() => setWinner(t)}
              >
                <Crest team={desk.teams[t]!} size="large" />
                <strong>{desk.teams[t]!.name}</strong>
                <small>{plural(side(desk, t).length, "player")}</small>
              </button>
            ))}
          </div>
          <fieldset className="choose" disabled={!winner}>
            <legend>And chose to</legend>
            <div className="tiles two">
              {(["bat", "bowl"] as const).map((c) => (
                <button key={c} type="button" className="tile" aria-pressed={choice === c} onClick={() => setChoice(c)}>
                  <strong>{c === "bat" ? "Bat first" : "Bowl first"}</strong>
                </button>
              ))}
            </div>
          </fieldset>
          <div className="sheet-foot">
            <button type="button" className="btn quiet" onClick={() => setStep(0)}>
              Back
            </button>
            <button
              type="button"
              className="btn primary big"
              disabled={!winner || !choice}
              onClick={async () => {
                if (await press({ kind: "toss", winner, choice: choice as "bat" })) setStep(2);
              }}
            >
              Record the toss
            </button>
          </div>
        </>
      )}
      {step === 2 && desk.toss && (
        <>
          <h1>Ready to start</h1>
          <p className="muted">
            {desk.teams[desk.toss.winner]!.name} won the toss and chose to {desk.toss.choice}.
          </p>
          <Openers key={desk.toss.winner + desk.toss.choice} desk={desk} press={press} back={() => setStep(1)} />
        </>
      )}
    </div>
  );
}
