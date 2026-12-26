import { useEffect, useMemo, useRef, useState } from "react";
import { oversText } from "../../../shared/cricket.ts";
import type { MatchInfo } from "../../../shared/types.ts";
import { api } from "../../lib/api.ts";
import { installPrompt, turnOffAlerts, turnOnAlerts } from "../../lib/device.ts";
import { toast, useSession } from "../../lib/hooks.ts";
import { liveMatch, type LiveState } from "../../lib/live.ts";
import { share } from "../../lib/share.ts";
import { useStore } from "../../lib/store.ts";
import { Ground, type GroundHandle } from "../../three/Ground.tsx";
import type { View } from "../../three/stadium.ts";
import { Account } from "../../ui/Auth.tsx";
import { Crest, Link, OverStrip, plural, timeText, Wordmark } from "../../ui/bits.tsx";
import { Icon } from "../../ui/icons.tsx";
import { Menu } from "../../ui/Menu.tsx";
import { standsAt } from "../parts/standsAt.ts";

const VIEWS: [View, string][] = [
  ["broadcast", "Pitch"],
  ["model", "Stands"],
  ["top", "Shots"],
];

/** The 3D ground with the last ball in it, the views of it, and the cheer button. */
export function Replay({ live, id }: { live: LiveState; id: string }) {
  const ground = useRef<GroundHandle>(null);
  const [view, setView] = useState<View>("broadcast");
  const b = live.latest;
  const shots = useMemo(
    () => (view === "top" ? live.balls.filter((x) => x.innings === b?.innings) : undefined),
    [view, live.balls, b?.innings],
  );
  const s = () => ground.current?.get();
  useEffect(() => {
    s()?.setView(view);
    s()?.setShift(0, view === "model" ? 0.03 : 0, view === "model" ? 1.12 : 1);
  }, [view]);
  useEffect(() => {
    if (live.cheers) s()?.cheer(live.cheers.n);
  }, [live.cheers]);
  const shout = b?.isWicket ? "Out" : b?.runsBat === 6 ? "Six" : b?.runsBat === 4 ? "Four" : "";
  return (
    <div className="replay">
      <Ground
        ref={ground}
        view="broadcast"
        match={live.match}
        latest={live.status === "offline" ? null : b}
        shots={shots}
        label="3D replay of the last ball. The commentary describes it in words."
      />
      {shout && view !== "top" && (
        <p key={b!.seq} className={`shout ${b!.isWicket ? "is-out" : ""}`} aria-hidden="true">
          {shout}
        </p>
      )}
      <div className="replay-tools">
        <div className="switch" role="group" aria-label="View of the ground">
          {VIEWS.map(([v, name]) => (
            <button key={v} type="button" aria-pressed={view === v} onClick={() => setView(v)}>
              {name}
            </button>
          ))}
        </div>
        <button type="button" className="cheer" onClick={() => liveMatch(id).cheer()}>
          <Icon name="star" />
          Cheer
          {live.cheers && Date.now() - live.cheers.at < 4000 && live.cheers.n > 1 ? (
            <span className="num">{live.cheers.n}</span>
          ) : null}
        </button>
      </div>
    </div>
  );
}

function Tools({ id, m }: { id: string; m: MatchInfo }) {
  const [alerts, setAlerts] = useState(false);
  const install = useStore(installPrompt);
  const session = useSession();
  useEffect(() => setAlerts(false), [m.fixture]);
  async function toggle() {
    try {
      if (alerts) {
        await turnOffAlerts(id);
        setAlerts(false);
        return toast("Wicket alerts are off.");
      }
      const problem = await turnOnAlerts(id);
      if (problem) return toast(problem, "bad");
      setAlerts(true);
      toast("Wicket alerts are on for the rest of this match.", "good");
    } catch {
      toast("Alerts didn't turn on. Check your connection and try again.", "bad");
    }
  }
  return (
    <div className="sb-tools">
      <button
        type="button"
        className={`btn plain alert-btn ${alerts ? "is-on" : ""}`}
        aria-pressed={alerts}
        aria-label="Wicket alerts"
        onClick={() => void toggle()}
      >
        <Icon name="bell" />
        <span>{alerts ? "Alerts on" : "Wicket alerts"}</span>
      </button>
      <button
        type="button"
        className="icon-btn"
        aria-label="Share this match"
        onClick={() => void share(m.title, location.origin + `/match/${id}`)}
      >
        <Icon name="share" />
      </button>
      <Menu label="More" className="icon-btn" button={<Icon name="more" />}>
        <a href={`/api/matches/${id}/scorecard.csv`} download>
          <Icon name="download" />
          Download the scorecard
        </a>
        <Link href={`/integrations/obs`}>
          <Icon name="live" />
          Put the score on a stream
        </Link>
        {install && (
          <button
            type="button"
            onClick={() => {
              install.prompt();
              installPrompt.set(null);
            }}
          >
            <Icon name="plus" />
            Install the app
          </button>
        )}
        {session?.user.role !== "fan" && session && m.mode === "auto" && (
          <button
            type="button"
            onClick={() => api("POST", `/matches/${id}/simulate`).catch((e) => toast(e.message, "bad"))}
          >
            <Icon name="bolt" />
            Bowl a ball now
          </button>
        )}
        {session?.user.studio && m.mode === "manual" && (
          <Link href={`/studio/match/${id}`}>
            <Icon name="card" />
            Open the scoring desk
          </Link>
        )}
      </Menu>
      <Account quiet="btn plain" />
    </div>
  );
}

function State({ live }: { live: LiveState }) {
  const m = live.match!;
  if (live.status === "offline")
    return (
      <p className="sb-state is-off" role="status">
        <Icon name="warn" />
        <span>You're offline. This is the score at {live.savedAt ? timeText(live.savedAt) : "your last visit"}.</span>
      </p>
    );
  if (live.status === "reconnecting")
    return (
      <p className="sb-state is-off" role="status">
        <Icon name="pulse" />
        Reconnecting. You'll get every ball you miss.
      </p>
    );
  if (m.status === "finished")
    return (
      <p className="sb-state" role="status">
        Finished
      </p>
    );
  return (
    <p className="sb-state" role="status">
      <span className="live-dot" />
      <span className="num">Live{live.fans > 1 && `, ${plural(live.fans, "fan")} watching`}</span>
    </p>
  );
}

/** The top of the match centre: who, how many, what is needed, and the ground. It wears the batting side's colour. */
export function Scoreboard({ live, id, ground }: { live: LiveState; id: string; ground: boolean }) {
  const m = live.match!;
  const b = live.latest?.innings === m.innings ? live.latest : null;
  const card = live.innings.find((c) => c.innings === m.innings);
  const crease = card?.batters.filter((x) => !x.out && (x.id === b?.batter.id || x.id === b?.nonStriker.id)) ?? [];
  const bowler = card?.bowlers.find((x) => x.id === b?.bowler.id);
  return (
    <header className={`sb on-kit ${ground ? "" : "is-short"}`}>
      <div className="sb-bar">
        <Wordmark />
        <Tools id={id} m={m} />
      </div>
      <div className="sb-main">
        <div className="sb-score">
          <div className="sb-team">
            <Crest team={m.batting} size="large" />
            <div>
              <h1>{m.batting.name}</h1>
              <p>
                {m.first
                  ? `Chasing ${m.first.score.runs + 1} against ${m.bowling.name}`
                  : `Batting first against ${m.bowling.name}`}
              </p>
            </div>
          </div>
          <p className="sb-total num">
            <b aria-label={`${m.score.runs} for ${m.score.wickets}`}>
              {m.score.runs}
              <i>/</i>
              {m.score.wickets}
            </b>
            <span>
              {oversText(m.score.legalBalls)}
              <small>overs</small>
            </span>
            <span>
              {m.score.runRate.toFixed(2)}
              <small>an over</small>
            </span>
          </p>
          <p className="sb-say">{standsAt(m, live.latest)}</p>
          {m.status !== "finished" && <OverStrip balls={live.balls} />}
          {m.status !== "finished" && b && (
            <dl className="sb-in">
              {crease.map((x) => (
                <div key={x.id}>
                  <dt>
                    {x.name}
                    {x.id === b.batter.id && <span className="sr"> faced the last ball</span>}
                  </dt>
                  <dd className="num">
                    <b>{x.runs}</b> off {x.balls}
                  </dd>
                </div>
              ))}
              {bowler && (
                <div>
                  <dt>{bowler.name}</dt>
                  <dd className="num">
                    <b>
                      {bowler.wickets} for {bowler.runs}
                    </b>{" "}
                    in {bowler.overs}
                  </dd>
                </div>
              )}
            </dl>
          )}
          <State live={live} />
        </div>
        {ground && <Replay live={live} id={id} />}
      </div>
    </header>
  );
}

/** The same score in one line, once the big one has scrolled away. */
export function SlimScore({ live }: { live: LiveState }) {
  const m = live.match!;
  const end = useRef<HTMLDivElement>(null);
  const [show, setShow] = useState(false);
  useEffect(() => {
    const watch = new IntersectionObserver(([e]) => setShow(!!e && !e.isIntersecting && e.boundingClientRect.top < 0));
    watch.observe(end.current!);
    return () => watch.disconnect();
  }, []);
  return (
    <>
      <div ref={end} className="slim-end" />
      <div className={`slim on-kit ${show ? "is-shown" : ""}`} aria-hidden="true">
        <Crest team={m.batting} size="small" />
        <b className="num">
          {m.score.runs}/{m.score.wickets}
        </b>
        <span className="num">{oversText(m.score.legalBalls)}</span>
        <OverStrip balls={live.balls} />
      </div>
    </>
  );
}
