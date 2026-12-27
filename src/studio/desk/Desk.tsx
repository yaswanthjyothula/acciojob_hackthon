import { useEffect, useState } from "react";
import { oversText, oversWords, runRate } from "../../../shared/cricket.ts";
import { canComeIn, playerOf, type Desk, type DeskBatter } from "../../../shared/desk.ts";
import type { ScoreReply } from "../../../shared/studio.ts";
import { api } from "../../lib/api.ts";
import { toast, useMedia, useTitle } from "../../lib/hooks.ts";
import { useLive } from "../../lib/live.ts";
import { Link } from "../../lib/nav.tsx";
import { Bones, inKit, OverStrip, plural } from "../../ui/bits.tsx";
import { Icon } from "../../ui/icons.tsx";
import { Menu } from "../../ui/Menu.tsx";
import { Sheet } from "../../ui/Sheet.tsx";
import { Bowlers } from "./Bowlers.tsx";
import { BallDetail } from "./LastBall.tsx";
import { Log } from "./Log.tsx";
import { Options } from "./Options.tsx";
import { Pad, type Extra } from "./Pad.tsx";
import { ScoreStrip } from "./ScoreStrip.tsx";
import { Openers, Setup } from "./Setup.tsx";
import { describe, useDesk, type DeskState, type DeskStore, type Press } from "./store.ts";
import { Wicket } from "./Wicket.tsx";
import { startPractice } from "../practice.ts";

const name = (d: Desk, id: string | null) => playerOf(d, id)?.name ?? "";
const rate = (runs: number, balls: number) => (balls ? ((runs * 100) / balls).toFixed(0) : "0");

/** Runs added since the last wicket, and by whom. */
export function partnership(d: Desk) {
  const at = d.balls.findLastIndex((b) => b.isWicket);
  const since = d.balls.slice(at + 1);
  return {
    runs: since.reduce((t, b) => t + b.runs, 0),
    balls: since.filter((b) => b.legal).length,
    last: d.balls[at] ?? null,
  };
}

/** Is it saved, and did the fans see it? The two things a scorer worries about. */
function LinkState({ s }: { s: DeskState }) {
  if (s.link === "offline")
    return (
      <span className="badge warn" role="status">
        {s.waiting ? `Offline, ${plural(s.waiting, "press", "presses")} kept here` : "Offline, keep scoring"}
      </span>
    );
  if (s.waiting)
    return (
      <span className="badge" role="status">
        Sending {s.waiting}
      </span>
    );
  return (
    <span className="badge good" role="status">
      {s.reachedMs !== null ? (
        <>
          Fans saw it in <b className="num">{Math.max(0.1, s.reachedMs / 1000).toFixed(1)} s</b>
        </>
      ) : (
        "Saved"
      )}
    </span>
  );
}

/** The two batters and the bowler, as the book has them. */
function Middle({ desk, press, canScore }: { desk: Desk; press(p: Press): Promise<boolean>; canScore: boolean }) {
  const [change, setChange] = useState<{ out: string; mistake: boolean } | null>(null);
  const [bowling, setBowling] = useState(false);
  const rows = [desk.striker, desk.nonStriker]
    .map((id) => desk.batters.find((b) => b.id === id))
    .filter((b): b is DeskBatter => !!b)
    .sort((a, b) => desk.batters.indexOf(a) - desk.batters.indexOf(b));
  const bowler = desk.bowlers.find((b) => b.id === desk.bowler);
  const next = canComeIn(desk).filter((p) => p.id !== desk.striker && p.id !== desk.nonStriker);
  const fresh = change?.mistake ? next.filter((p) => !desk.batters.some((b) => b.id === p.id)) : next;
  const p = partnership(desk);
  return (
    <section className="middle" aria-label="In the middle">
      <table>
        <thead>
          <tr>
            <th>Batting</th>
            <th className="n">R</th>
            <th className="n">B</th>
            <th className="n wide-only">4s</th>
            <th className="n wide-only">6s</th>
            <th className="n">SR</th>
            <td />
          </tr>
        </thead>
        <tbody>
          {rows.map((b) => (
            <tr key={b.id} className={b.id === desk.striker ? "facing" : ""}>
              <th>
                {name(desk, b.id)}
                {b.id === desk.striker && <span className="facing-mark">facing</span>}
              </th>
              <td className="n strong">{b.runs}</td>
              <td className="n">{b.balls}</td>
              <td className="n wide-only">{b.fours}</td>
              <td className="n wide-only">{b.sixes}</td>
              <td className="n">{rate(b.runs, b.balls)}</td>
              <td className="n">
                {canScore && !!next.length && (
                  <Menu label={`Change ${name(desk, b.id)}`} className="icon-btn" button={<Icon name="more" />}>
                    <button type="button" onClick={() => setChange({ out: b.id, mistake: false })}>
                      <Icon name="user" />
                      Goes off hurt
                    </button>
                    <button
                      type="button"
                      disabled={b.balls > 0}
                      onClick={() => setChange({ out: b.id, mistake: true })}
                    >
                      <Icon name="swap" />
                      Wrong batter, change them
                    </button>
                  </Menu>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <table>
        <thead>
          <tr>
            <th>Bowling</th>
            <th className="n">O</th>
            <th className="n">M</th>
            <th className="n">R</th>
            <th className="n">W</th>
            <td />
          </tr>
        </thead>
        <tbody>
          <tr>
            <th>{desk.bowler ? name(desk, desk.bowler) : <span className="muted">Choose who bowls next</span>}</th>
            {["legalBalls", "maidens", "runs", "wickets"].map((k) => (
              <td key={k} className={`n ${k === "wickets" ? "strong" : ""}`}>
                {k === "legalBalls" ? oversText(bowler?.legalBalls ?? 0) : ((bowler as any)?.[k] ?? 0)}
              </td>
            ))}
            <td className="n">
              {canScore && desk.bowler && !desk.over.open && (
                <button type="button" className="btn plain small" onClick={() => setBowling(true)}>
                  Change
                </button>
              )}
            </td>
          </tr>
        </tbody>
      </table>
      <p className="stand-line hint">
        Partnership <b className="num">{p.runs}</b> off <b className="num">{p.balls}</b>
        {p.last?.out && (
          <>
            . Last out: {p.last.out.name},{" "}
            <span className="num">
              {p.last.score.runs}/{p.last.score.wickets}
            </span>
          </>
        )}
      </p>
      {change && (
        <Sheet
          title={change.mistake ? "Who is really batting?" : `${name(desk, change.out)} goes off hurt`}
          onClose={() => setChange(null)}
        >
          <p className="muted">
            {change.mistake
              ? "They haven't faced a ball, so nothing in the book changes except the name."
              : "It isn't a wicket, and they can come back later. Who comes in?"}
          </p>
          {fresh.length ? (
            <div className="chips">
              {fresh.map((x) => (
                <button
                  key={x.id}
                  type="button"
                  className="chip"
                  onClick={async () => {
                    if (await press({ kind: "batter", out: change.out, in: x.id, mistake: change.mistake }))
                      setChange(null);
                  }}
                >
                  {x.name}
                </button>
              ))}
            </div>
          ) : (
            <p className="empty">Nobody is left to come in.</p>
          )}
        </Sheet>
      )}
      {bowling && (
        <Sheet title="Change the bowler" onClose={() => setBowling(false)}>
          <Bowlers
            desk={desk}
            onPick={async (id) => {
              if (await press({ kind: "bowler", player: id })) setBowling(false);
            }}
          />
        </Sheet>
      )}
    </section>
  );
}

function Scorecard({ desk }: { desk: Desk }) {
  const out = desk.batters.filter((b) => b.out && b.outKind !== "retired hurt").length;
  return (
    <div className="mini-card scroll-x">
      <table>
        <thead>
          <tr>
            <th>Batting</th>
            <th className="n">R</th>
            <th className="n">B</th>
            <th className="n">4s</th>
            <th className="n">6s</th>
            <th className="n">SR</th>
          </tr>
        </thead>
        <tbody>
          {desk.batters.map((b) => (
            <tr key={b.id}>
              <th>
                {name(desk, b.id)}
                <small>{b.out ?? "not out"}</small>
              </th>
              <td className="n strong">{b.runs}</td>
              <td className="n">{b.balls}</td>
              <td className="n">{b.fours}</td>
              <td className="n">{b.sixes}</td>
              <td className="n">{rate(b.runs, b.balls)}</td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr>
            <th>Extras</th>
            <td className="n strong">{desk.score.extras}</td>
            <td colSpan={4} />
          </tr>
          <tr>
            <th>Total</th>
            <td className="n strong">{desk.score.runs}</td>
            <td colSpan={4}>
              {plural(out, "wicket")}, {oversWords(desk.score.legalBalls)}
            </td>
          </tr>
        </tfoot>
      </table>
      <table>
        <thead>
          <tr>
            <th>Bowling</th>
            <th className="n">O</th>
            <th className="n">M</th>
            <th className="n">R</th>
            <th className="n">W</th>
            <th className="n">Econ</th>
          </tr>
        </thead>
        <tbody>
          {desk.bowlers.map((b) => (
            <tr key={b.id}>
              <th>{name(desk, b.id)}</th>
              <td className="n">{oversText(b.legalBalls)}</td>
              <td className="n">{b.maidens}</td>
              <td className="n">{b.runs}</td>
              <td className="n strong">{b.wickets}</td>
              <td className="n">{runRate(b.runs, b.legalBalls).toFixed(1)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Between innings, and after the last ball. */
function Pause({
  desk,
  store,
  press,
  canScore,
  onShare,
}: {
  desk: Desk;
  store: DeskStore;
  press(p: Press): Promise<boolean>;
  canScore: boolean;
  onShare(): void;
}) {
  const [undoing, setUndoing] = useState(false);
  const undo = canScore && !!desk.balls.length && (
    <button
      type="button"
      className="btn quiet"
      disabled={undoing}
      onClick={async () => {
        setUndoing(true);
        const no = await store.undo();
        setUndoing(false);
        if (no) toast(no, "bad");
      }}
    >
      <Icon name="undo" />
      Take back the last ball
    </button>
  );
  const reopen = canScore && desk.canReopen && (
    <button type="button" className="btn quiet" onClick={() => void press({ kind: "reopen" })}>
      <Icon name="undo" />
      Carry on with this innings
    </button>
  );
  if (desk.phase === "innings_over") {
    const bat = desk.teams[desk.batting!]!;
    const next = desk.teams[desk.bowling!]!;
    return (
      <section className="pause">
        <h1>
          {next.name} need {desk.score.runs + 1} to win
        </h1>
        <p className="lede">
          {bat.name} made {desk.score.runs} for {desk.score.wickets} in {oversWords(desk.score.legalBalls)}.
        </p>
        <div className="row">{reopen || undo}</div>
        {canScore && <Openers desk={desk} press={press} />}
      </section>
    );
  }
  return (
    <section className="pause">
      <Icon name="trophy" />
      <h1>{desk.result ?? "The match is over"}</h1>
      <p className="lede">The scorecard is saved for good. The link keeps working.</p>
      <div className="row">
        <Link className="btn primary" href={`/match/${desk.id}`}>
          See the scorecard
        </Link>
        <button type="button" className="btn quiet" onClick={onShare}>
          <Icon name="share" />
          Share the result
        </button>
        {reopen || undo}
      </div>
    </section>
  );
}

const TABS = [
  ["last", "Last ball"],
  ["log", "Ball by ball"],
  ["card", "Scorecard"],
] as const;

export default function DeskPage({ id }: { id: string }) {
  const [store, s] = useDesk(id);
  const live = useLive(id);
  const wide = useMedia("(min-width: 1080px)");
  const [wicket, setWicket] = useState<{ extra: Extra | null } | null>(null);
  const [tab, setTab] = useState<(typeof TABS)[number][0]>("last");
  const [sharing, setSharing] = useState(false);
  const [bowling, setBowling] = useState(false);
  const desk = s.view;
  useEffect(() => store.heard(live.seq), [store, live.seq]);
  useEffect(() => {
    if (live.changes) store.sync();
  }, [store, live.changes]);
  useTitle(
    desk
      ? `${desk.teams[desk.batting ?? desk.home]!.short} ${desk.score.runs}/${desk.score.wickets} (${oversText(desk.score.legalBalls)}) Scoring desk`
      : "Scoring desk",
  );

  if (s.status === "missing")
    return (
      <section className="empty-page">
        <h1>There is no match here</h1>
        <p>It may have been archived, or you may not be its scorer.</p>
        <Link className="btn primary" href="/studio/matches">
          See your matches
        </Link>
      </section>
    );
  if (s.status === "simulated")
    return (
      <section className="empty-page">
        <h1>The simulator scores this one</h1>
        <p>To score by hand, start a practice match. It opens in a few seconds, with two full teams ready to go.</p>
        <div className="row">
          <button type="button" className="btn primary" onClick={() => void startPractice()}>
            Start a practice match
          </button>
          <Link className="btn quiet" href="/studio/matches">
            See your matches
          </Link>
        </div>
      </section>
    );
  if (s.status === "failed")
    return (
      <section className="empty-page">
        <h1>The desk couldn't open</h1>
        <p>{s.problem}</p>
        <button type="button" className="btn primary" onClick={() => void store.load()}>
          Try again
        </button>
      </section>
    );
  if (!desk)
    return (
      <section className="desk">
        <Bones n={8} />
      </section>
    );

  const press = async (p: Press) => {
    const no = await store.press(p);
    if (no) toast(no, "bad");
    return !no;
  };
  const undo = async () => {
    const no = await store.undo();
    toast(no ?? "Taken back.", no ? "bad" : "info");
  };
  const canScore = s.can.score && desk.mode === "manual";
  const playing = desk.phase === "live";
  const last = desk.balls.at(-1);
  const needsBowler = playing && !desk.bowler;
  const kit = inKit(desk.teams[desk.batting ?? desk.home]!.colour);
  const log = (
    <Log
      desk={desk}
      sent={desk.seq - s.waiting}
      canScore={canScore}
      save={(seq, d) => store.detail(seq, d)}
      rewind={async (n) => {
        const no = await store.rewind(n);
        toast(no ?? `${plural(n, "ball")} taken back.`, no ? "bad" : "info");
      }}
    />
  );
  const detail =
    last && last.innings === desk.innings && canScore ? (
      <BallDetail key={last.seq} ball={last} save={(d) => store.detail(last.seq, d)} first />
    ) : (
      <p className="empty">Score a ball and you can add where it went, its length and its speed here.</p>
    );

  return (
    <div className="desk" style={kit}>
      <header className="desk-head">
        <Link href="/studio/matches" className="icon-btn" aria-label="All matches">
          <Icon name="back" />
        </Link>
        <h1>
          {desk.title}
          <small>
            {desk.teams[desk.home]!.name} v {desk.teams[desk.away]!.name}
          </small>
        </h1>
        {canScore && <LinkState s={s} />}
        <span className="badge fans">
          <Icon name="eye" />
          <span className="num">{live.fans}</span>
          <span className="sr"> watching</span>
        </span>
        <button type="button" className="btn quiet small share-btn" onClick={() => setSharing(true)}>
          <Icon name="share" />
          Share
        </button>
        <Options
          desk={desk}
          store={store}
          press={press}
          can={s.can}
          scorers={s.scorers}
          listing={s.listing}
          sharing={sharing}
          setSharing={setSharing}
        />
      </header>

      {s.refused && (
        <section className="refused" role="alert">
          <div>
            <strong>
              {s.refused.stale
                ? "Somebody else scored this match while you were away."
                : "The last press wasn't added."}
            </strong>
            <p>
              {s.refused.reason}
              {s.refused.lost.length > 0 &&
                ` Not in the book: ${s.refused.lost
                  .slice(0, 6)
                  .map((a) => describe(desk, a))
                  .join(", ")}${s.refused.lost.length > 6 ? ` and ${s.refused.lost.length - 6} more` : ""}.`}
            </p>
          </div>
          <div className="row">
            {s.refused.stale && s.refused.lost.length > 0 && (
              <button type="button" className="btn quiet small" onClick={() => store.resolve(true)}>
                Add them after the latest ball
              </button>
            )}
            <button type="button" className="btn quiet small" onClick={() => store.resolve(false)}>
              {s.refused.lost.length ? "Leave them out" : "Close"}
            </button>
          </div>
        </section>
      )}

      {desk.phase === "scheduled" ? (
        canScore ? (
          <Setup desk={desk} store={store} press={press} />
        ) : (
          <section className="empty-page">
            <h1>Waiting for the first ball</h1>
            <p>The scorer hasn't started this match yet.</p>
          </section>
        )
      ) : (
        <div className="desk-grid">
          <div className="desk-main">
            <ScoreStrip desk={desk} />
            {playing ? (
              <>
                <Middle desk={desk} press={press} canScore={canScore} />
                <div className="this-over">
                  <p>
                    <b>Over {desk.over.open || !desk.over.no ? Math.max(1, desk.over.no) : desk.over.no}</b>{" "}
                    <span className="num">{plural(desk.over.runs, "run")}</span>
                  </p>
                  <OverStrip balls={desk.balls} />
                </div>
                {!canScore ? (
                  <p className="note">
                    {desk.mode === "auto"
                      ? "The simulator scores this match, so there is no pad. Start a practice match to try it."
                      : "You can watch this match here, but only its scorers can change it."}
                  </p>
                ) : needsBowler || bowling ? (
                  <Bowlers
                    desk={desk}
                    onPick={async (p) => {
                      if (await press({ kind: "bowler", player: p })) setBowling(false);
                    }}
                  />
                ) : (
                  <Pad
                    desk={desk}
                    paused={!!wicket}
                    undoes={last && last.innings === desk.innings ? describeBall(last) : null}
                    onBall={(p) => void press(p)}
                    onWicket={(extra) => setWicket({ extra })}
                    onUndo={() => void undo()}
                    onSwap={() => void press({ kind: "swap" })}
                  />
                )}
                {needsBowler && canScore && last && (
                  <button type="button" className="btn quiet block" onClick={() => void undo()}>
                    <Icon name="undo" />
                    Undo the last ball, {describeBall(last)}
                  </button>
                )}
                {canScore && desk.practice && <Practice id={id} store={store} />}
              </>
            ) : (
              <Pause desk={desk} store={store} press={press} canScore={canScore} onShare={() => setSharing(true)} />
            )}
          </div>
          <div className="desk-side">
            {wide ? (
              <>
                {playing && (
                  <section className="panel">
                    <h2>Last ball</h2>
                    {detail}
                  </section>
                )}
                <section className="panel">
                  <h2>Scorecard</h2>
                  <Scorecard desk={desk} />
                </section>
              </>
            ) : (
              <>
                <div className="switch" role="group" aria-label="More about the innings">
                  {TABS.map(([k, label]) => (
                    <button key={k} type="button" aria-pressed={tab === k} onClick={() => setTab(k)}>
                      {label}
                    </button>
                  ))}
                </div>
                {tab === "last" ? detail : tab === "log" ? log : <Scorecard desk={desk} />}
              </>
            )}
          </div>
          {wide && (
            <div className="desk-log">
              <section className="panel">
                <h2>Ball by ball</h2>
                {log}
              </section>
            </div>
          )}
        </div>
      )}
      {wicket && playing && (
        <Wicket
          desk={desk}
          extra={wicket.extra}
          onClose={() => setWicket(null)}
          onDone={async (o) => {
            if (await press({ kind: "ball", ball: o })) {
              setWicket(null);
              navigator.vibrate?.([30, 60, 90]);
            }
          }}
        />
      )}
    </div>
  );
}
const describeBall = (b: Desk["balls"][number]) =>
  describe({} as Desk, {
    id: "",
    after: 0,
    kind: "ball",
    ball: {
      bat: b.runsBat,
      extras: b.extras,
      extra: b.extraType ?? undefined,
      wicket: (b.wicketKind as "caught") ?? undefined,
    },
  });

/** A practice match can play itself for a while, so there is something on the board to work with. */
function Practice({ id, store }: { id: string; store: DeskStore }) {
  const [busy, setBusy] = useState(false);
  const bowl = async (balls: number) => {
    setBusy(true);
    const no = await store.change(async () => {
      await store.flush();
      return { desk: (await api<ScoreReply>("POST", `/studio/matches/${id}/bowl`, { balls })).desk };
    });
    setBusy(false);
    if (no) toast(no, "bad");
  };
  return (
    <div className="practice">
      <p>
        <strong>Practice match.</strong> Score it yourself, or let the simulator bowl. Only people with the link can see
        it.
      </p>
      <div className="row">
        <button type="button" className="btn quiet small" disabled={busy} onClick={() => void bowl(1)}>
          Bowl a ball
        </button>
        <button type="button" className="btn quiet small" disabled={busy} onClick={() => void bowl(6)}>
          Bowl an over
        </button>
      </div>
    </div>
  );
}
