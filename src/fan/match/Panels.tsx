import { useEffect, useMemo, useRef, useState } from "react";
import type { LeaderRow, Prediction } from "../../../shared/types.ts";
import { api } from "../../lib/api.ts";
import { toast, useSession } from "../../lib/hooks.ts";
import type { LiveState } from "../../lib/live.ts";
import { Ground, type GroundHandle } from "../../three/Ground.tsx";
import { Mark, OverStrip, tone } from "../../ui/bits.tsx";
import { signIn } from "../../ui/Auth.tsx";
import { PredictBox } from "../parts/Predict.tsx";
import { OverChart } from "./OverChart.tsx";

export function LivePanel({ live }: { live: LiveState }) {
  const ground = useRef<GroundHandle>(null);
  const session = useSession();
  const [overs, setOvers] = useState(4);
  const [top, setTop] = useState(false);
  const { match, latest, balls } = live;
  const groups = useMemo(() => {
    const out: { key: string; innings: number; over: number; batting: string; runs: number; wickets: number; balls: typeof balls }[] = [];
    for (let i = balls.length - 1; i >= 0; i--) {
      const b = balls[i]!, key = `${b.innings}-${b.over}`;
      let g = out.at(-1);
      if (g?.key !== key) out.push((g = { key, innings: b.innings, over: b.over, batting: b.batting, runs: 0, wickets: 0, balls: [] }));
      g.balls.push(b); g.runs += b.runs; g.wickets += Number(b.isWicket);
    }
    return out;
  }, [balls]);
  const shots = useMemo(() => (top ? balls.filter((b) => b.innings === latest?.innings) : undefined), [top, balls, latest?.innings]);
  useEffect(() => { ground.current?.get()?.setView(top ? "top" : "broadcast"); }, [top]);
  const [batting, bowling] = latest && match ? [match.batting, match.bowling] : [undefined, undefined];
  const done = live.innings.filter((c) => c.done && c.summary).at(-1);

  return (
    <>
      <div className="view">
        <Ground ref={ground} view="broadcast" latest={live.status === "offline" ? null : latest} shots={shots} batting={batting?.colour} bowling={bowling?.colour} label="3D replay of the latest ball. The commentary below describes it in words." />
        {latest && <p className={`shout ${tone(latest)}`} key={latest.seq} aria-hidden="true">{latest.isWicket ? "Out" : latest.runsBat === 6 ? "Six" : latest.runsBat === 4 ? "Four" : ""}</p>}
        <div className="view-tools">
          <button onClick={() => ground.current?.get()?.turn(-0.5)} aria-label="Turn the ground left">‹</button>
          <button className="wide" aria-pressed={top} onClick={() => setTop(!top)}>{top ? "Back to the match" : "All shots"}</button>
          <button onClick={() => ground.current?.get()?.turn(0.5)} aria-label="Turn the ground right">›</button>
        </div>
      </div>
      <div className="this-over"><h2>This over</h2><OverStrip balls={balls} />
        {session?.user.role === "admin" && <button className="btn quiet" onClick={() => api("POST", `/matches/${match!.id}/simulate`).catch((e) => toast(e.message, "bad"))}>Bowl a ball now</button>}</div>
      {done?.summary && (
        <section className="summary" aria-label="Innings summary">
          <h2>{done.summary.headline}</h2>
          <ul>{done.summary.highlights.map((h) => <li key={h}>{h}</li>)}</ul>
          <small>{done.summary.source === "ai" ? "Written by AI from the scorecard" : "From the scorecard"}</small>
        </section>
      )}
      {!balls.length && <p className="hint">The first ball is on its way.</p>}
      {groups.slice(0, overs).map((g) => (
        <section className="over" key={g.key} aria-label={`Over ${g.over}`}>
          <h3>Over {g.over}<span>{g.batting} {g.runs} {g.runs === 1 ? "run" : "runs"}{g.wickets ? `, ${g.wickets} out` : ""}</span></h3>
          <ol>{g.balls.map((b) => (
            <li key={b.seq} className={tone(b)}><span className="when">{b.overText}</span><Mark ball={b} /><p title={b.commentarySource === "ai" ? "Written by AI from this ball's data" : undefined}>{b.commentary}</p></li>
          ))}</ol>
        </section>
      ))}
      {groups.length > overs && <button className="btn quiet more" onClick={() => setOvers(overs + 6)}>Show earlier overs</button>}
    </>
  );
}

export function CardPanel({ live }: { live: LiveState }) {
  const [pick, setPick] = useState<number | null>(null);
  const card = live.innings.find((c) => c.innings === pick) ?? live.innings.at(-1);
  useEffect(() => setPick(null), [live.match?.fixture]);
  if (!card) return <p className="hint">The scorecard appears with the first ball.</p>;
  const current = !card.done && card.innings === live.latest?.innings;
  const crease = current ? new Set([live.latest?.batter.id, live.latest?.nonStriker.id]) : null;
  return (
    <>
      <h2>Scorecard</h2>
      {live.innings.length > 1 && (
        <div className="switch" role="group" aria-label="Innings">
          {live.innings.map((c) => <button key={c.innings} aria-pressed={c === card} onClick={() => setPick(c.innings)}>{c.batting.name}</button>)}
        </div>
      )}
      <p className="total"><strong>{card.batting.name}</strong><span>{card.score.runs}/{card.score.wickets} in {card.score.overs} overs</span></p>
      <div className="scroll"><table>
        <thead><tr><th>Batter</th><th className="n">Runs</th><th className="n">Balls</th><th className="n">4s</th><th className="n">6s</th><th className="n">SR</th></tr></thead>
        <tbody>{card.batters.map((b) => (
          <tr key={b.id} className={crease?.has(b.id) && !b.out ? "in" : ""}><th scope="row">{b.name}<small>{b.out ?? "not out"}</small></th><td className="n strong">{b.runs}</td><td className="n">{b.balls}</td><td className="n">{b.fours}</td><td className="n">{b.sixes}</td><td className="n">{b.strikeRate.toFixed(1)}</td></tr>
        ))}</tbody></table></div>
      <p className="hint">Extras {card.extras}. Run rate {card.score.runRate.toFixed(2)}.{card.yetToBat.length ? ` Still to bat: ${card.yetToBat.join(", ")}.` : ""}</p>
      <div className="scroll"><table>
        <thead><tr><th>Bowler</th><th className="n">Overs</th><th className="n">Runs</th><th className="n">Wkts</th><th className="n">Econ</th></tr></thead>
        <tbody>{card.bowlers.map((b) => (
          <tr key={b.id} className={current && b.id === live.latest?.bowler.id ? "in" : ""}><th scope="row">{b.name}</th><td className="n">{b.overs}</td><td className="n">{b.runs}</td><td className="n strong">{b.wickets}</td><td className="n">{b.economy.toFixed(2)}</td></tr>
        ))}</tbody></table></div>
      <OverChart balls={live.balls.filter((b) => b.innings === card.innings)} overs={live.match?.overs ?? 20} />
    </>
  );
}

export function PredictPanel({ live, mine, reload }: { live: LiveState; mine: Prediction[]; reload(): Promise<unknown> }) {
  const session = useSession();
  const [scope, setScope] = useState<"match" | "all">("all");
  const [board, setBoard] = useState<{ leaderboard: LeaderRow[]; me: LeaderRow | null } | null>(null);
  const [failed, setFailed] = useState(false);
  const id = live.match!.id;
  useEffect(() => {
    let old = false;
    api("GET", `/matches/${id}/leaderboard?scope=${scope}`).then((b) => { if (!old) { setBoard(b); setFailed(false); } }).catch(() => { if (!old) setFailed(true); });
    return () => { old = true; };
  }, [id, scope, live.overs, live.match!.fixture, session?.token]);
  return (
    <>
      <h2>Predict the next over</h2>
      <PredictBox live={live} mine={mine} reload={reload} />
      {mine.length > 0 && (
        <ul className="picks" aria-label="Your predictions in this match">{mine.slice(0, 5).map((p) => (
          <li key={`${p.fixture}-${p.innings}-${p.over}`}><span>Innings {p.innings}, over {p.over}</span><span>{p.bucket}</span>
            <strong>{p.status === "open" ? "Waiting" : p.status === "void" ? "Not bowled" : `${p.points} pts, went for ${p.actualRuns}`}</strong></li>
        ))}</ul>
      )}
      <div className="row"><h2>Leaderboard</h2>
        <div className="switch" role="group" aria-label="Leaderboard period"><button aria-pressed={scope === "all"} onClick={() => setScope("all")}>All time</button><button aria-pressed={scope === "match"} onClick={() => setScope("match")}>This match</button></div></div>
      {failed && !board ? <p className="hint">The leaderboard didn't load. It tries again after the next over.</p>
        : !board ? <p className="hint">Loading the leaderboard</p>
        : !board.leaderboard.length ? <p className="hint">Nobody has scored yet. Call the next over and take the top spot.</p>
        : <ol className="board">{board.leaderboard.slice(0, 10).concat(board.me && !board.leaderboard.slice(0, 10).some((r) => r.userId === board.me!.userId) ? [board.me] : []).map((r) => (
          <li key={r.userId} className={r.userId === session?.user.id ? "me" : ""}><span className="rank">{r.rank}</span><span className="name">{r.name}</span><small>{r.exact} exact</small><strong>{r.points}</strong></li>
        ))}</ol>}
      {!session && <button className="btn quiet" onClick={() => void signIn("Create an account to join the leaderboard.")}>Join the leaderboard</button>}
    </>
  );
}
