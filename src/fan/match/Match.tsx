import { useEffect, useState, type ReactNode } from "react";
import { chase } from "../../../shared/cricket.ts";
import type { Ball } from "../../../shared/types.ts";
import { installPrompt, turnOffAlerts, turnOnAlerts } from "../../lib/device.ts";
import { toast, useMedia, useStore, useTitle } from "../../lib/hooks.ts";
import { useLive, type LiveState } from "../../lib/live.ts";
import { Ask } from "../parts/Ask.tsx";
import { Account } from "../../ui/Auth.tsx";
import { Link, Plates, Wordmark } from "../../ui/bits.tsx";
import { Chat } from "../parts/Chat.tsx";
import { usePredictions } from "../parts/Predict.tsx";
import { CardPanel, LivePanel, PredictPanel } from "./Panels.tsx";

const TABS = ["Live", "Scorecard", "Predict", "Chat", "Ask"] as const;
type Tab = (typeof TABS)[number];

export default function Match({ id }: { id: string }) {
  const live = useLive(id);
  const wide = useMedia("(min-width: 1120px)");
  const [tab, setTab] = useState<Tab>("Live");
  const { mine, load } = usePredictions(live);
  const m = live.match;
  useTitle(m ? `${m.batting.short} ${m.score.runs}/${m.score.wickets} (${m.score.overs}) Krikbuzz Live` : "Krikbuzz Live");
  useEffect(() => { if (live.caughtUp) toast(`You're back. ${live.caughtUp.count} balls you missed have been filled in.`, "good"); }, [live.caughtUp]);

  if (live.status === "missing") return <Message title="There's no match here"><p>The link may be old. The demo match is always on.</p><Link className="btn primary" href="/match/demo">Open the live match</Link></Message>;
  if (!m) return live.status === "offline"
    ? <Message title="You're offline"><p>Open the match once while you're connected, and its scorecard will be saved here for next time.</p><button className="btn primary" onClick={() => location.reload()}>Try again</button></Message>
    : <Skeleton />;

  const panels: Record<Tab, ReactNode> = {
    Live: <LivePanel live={live} />, Scorecard: <CardPanel live={live} />, Predict: <PredictPanel live={live} mine={mine} reload={load} />,
    Chat: <><h2>Fan chat</h2><Chat live={live} /></>, Ask: <><h2>Ask the match</h2><Ask matchId={id} /></>,
  };
  return (
    <div className="match">
      <a className="skip" href="#content">Skip to the match</a>
      <Scoreboard live={live} id={id} />
      <Announcer latest={live.latest} />
      {wide ? (
        <main id="content" className="columns">
          <div className="col">{<section className="panel live">{panels.Live}</section>}</div>
          <div className="col">{(["Predict", "Scorecard"] as const).map((t) => <section className="panel" key={t}>{panels[t]}</section>)}</div>
          <div className="col">{(["Ask", "Chat"] as const).map((t) => <section className="panel" key={t}>{panels[t]}</section>)}</div>
        </main>
      ) : (
        <>
          <main id="content" className="single">{TABS.map((t) => <section key={t} id={`panel-${t}`} role="tabpanel" aria-labelledby={`tab-${t}`} hidden={tab !== t} className={`panel ${t === "Live" ? "live" : ""}`}>{panels[t]}</section>)}</main>
          <nav className="tab-bar" aria-label="Match sections"><div className="tabs" role="tablist" aria-label="Match sections" onKeyDown={(e) => {
            const by = { ArrowRight: 1, ArrowLeft: -1 }[e.key]; if (!by) return;
            const next = TABS[(TABS.indexOf(tab) + by + TABS.length) % TABS.length]!; setTab(next); document.getElementById(`tab-${next}`)?.focus();
          }}>
            {TABS.map((t) => <button key={t} id={`tab-${t}`} role="tab" aria-selected={tab === t} aria-controls={`panel-${t}`} tabIndex={tab === t ? 0 : -1} onClick={() => { setTab(t); scrollTo(0, 0); }}><Icon name={t} />{t}</button>)}
          </div></nav>
        </>
      )}
    </div>
  );
}

const PATHS: Record<Tab, string> = {
  Live: "M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8M5.6 5.6a9 9 0 0 0 0 12.8M18.4 5.6a9 9 0 0 1 0 12.8", Scorecard: "M5 4h14v16H5zM5 9h14M12 9v11",
  Predict: "M12 3a9 9 0 1 0 9 9M12 8a4 4 0 1 0 4 4M12 12l8-8M17 3v4h4", Chat: "M4 5h16v11H10l-5 4v-4H4z", Ask: "M9 9a3 3 0 1 1 4.5 2.6c-1 .6-1.5 1.2-1.5 2.4M12 17.5v.5",
};
const Icon = ({ name }: { name: Tab }) => <svg viewBox="0 0 24 24" aria-hidden="true"><path d={PATHS[name]} fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinejoin="round" strokeLinecap="round" /></svg>;

/** Speaks the moments that matter. Reading out every ball, every 2.5 seconds, would drown a screen reader. */
function Announcer({ latest }: { latest: Ball | null }) {
  const [text, setText] = useState("");
  useEffect(() => {
    if (!latest) return;
    if (latest.isWicket || latest.runsBat >= 4) setText(`${latest.commentary} ${latest.batting} ${latest.score.runs} for ${latest.score.wickets}.`);
    else if (latest.overDone) setText(`End of over ${latest.over}. ${latest.batting} ${latest.score.runs} for ${latest.score.wickets}.`);
  }, [latest?.seq]);
  return <p className="sr" role="status">{text}</p>;
}

function Scoreboard({ live, id }: { live: LiveState; id: string }) {
  const m = live.match!, s = m.score, c = chase(s, m.overs), b = live.latest;
  const first = m.innings === 2 ? live.innings.find((i) => i.innings === 1) : null;
  const winner = b?.inningsDone && b.innings === 2;
  const [alerts, setAlerts] = useState(false);
  const install = useStore(installPrompt);
  useEffect(() => { setAlerts(false); }, [m.fixture]);
  async function toggle() {
    try {
      if (alerts) { await turnOffAlerts(id); setAlerts(false); return toast("Wicket alerts are off."); }
      const problem = await turnOnAlerts(id);
      if (problem) return toast(problem, "bad");
      setAlerts(true); toast("Wicket alerts are on for the rest of this match.", "good");
    } catch { toast("Alerts didn't turn on. Check your connection and try again.", "bad"); }
  }
  return (
    <header className="scoreboard">
      <div className="bar">
        <Wordmark />
        <div className="bar-tools">
          {install && <button className="btn quiet" onClick={() => { install.prompt(); installPrompt.set(null); }}>Install app</button>}
          <button className="btn quiet" aria-pressed={alerts} onClick={() => void toggle()}>{alerts ? "Alerts on" : "Wicket alerts"}</button>
          <Account />
        </div>
      </div>
      <div className="score">
        <div className="teams"><h1><i style={{ background: m.batting.colour }} />{m.batting.name}</h1><p>batting against {m.bowling.name}</p></div>
        <Plates text={`${s.runs}/${s.wickets}`} label={`${s.runs} for ${s.wickets}`} size="big" />
        <dl>
          <div><dt>Overs</dt><dd>{s.overs}</dd></div>
          <div><dt>Run rate</dt><dd>{s.runRate.toFixed(2)}</dd></div>
          {c && <div><dt>Target</dt><dd>{s.target}</dd></div>}
          {c && !b?.inningsDone && <div><dt>Need</dt><dd>{c.need} off {c.ballsLeft}</dd></div>}
        </dl>
        {b && <p className="pair"><span><strong>{b.batter.name}</strong> {b.batter.runs} off {b.batter.balls}</span><span><strong>{b.bowler.name}</strong> {b.bowler.wickets} for {b.bowler.runs}</span></p>}
      </div>
      <p className={`state ${live.status}`} role="status">
        {live.status === "live" ? <><i /> {winner ? "That's the match. The next one is about to start." : b?.inningsDone ? "Innings over. The chase is about to start." : <>Live{live.fans > 1 ? `, ${live.fans} fans watching` : ""}{first ? `. ${first.batting.name} made ${first.score.runs}/${first.score.wickets}` : ""}</>}</>
          : live.status === "reconnecting" ? <><i /> Connection lost. Reconnecting, and you'll get every ball you miss.</>
          : <><i /> You're offline. Score saved {live.savedAt ? new Date(live.savedAt).toLocaleString("en-IN", { hour: "numeric", minute: "2-digit", day: "numeric", month: "short" }) : "earlier"}.</>}
      </p>
    </header>
  );
}

function Message({ title, children }: { title: string; children: ReactNode }) {
  return <main className="message"><Wordmark /><h1>{title}</h1>{children}</main>;
}
function Skeleton() {
  return <div className="match" aria-busy="true"><header className="scoreboard"><div className="bar"><Wordmark /></div><div className="score"><p className="sr" role="status">Loading the match</p><span className="bone w40" /><span className="bone tall" /></div></header><main className="single"><section className="panel live"><span className="bone view" />{[1, 2, 3, 4].map((n) => <span className="bone" key={n} />)}</section></main></div>;
}
