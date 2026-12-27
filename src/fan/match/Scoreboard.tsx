import { useEffect, useMemo, useRef, useState } from "react";
import { oversText } from "../../../shared/cricket.ts";
import type { MatchInfo } from "../../../shared/types.ts";
import { api } from "../../lib/api.ts";
import { installPrompt, turnOffAlerts, turnOnAlerts } from "../../lib/device.ts";
import { toast, useMedia, useSession } from "../../lib/hooks.ts";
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
import { Caption } from "./Caption.tsx";

const VIEWS: [View, string][] = [
  ["broadcast", "Pitch"],
  ["model", "Stands"],
  ["top", "Shots"],
];

const LIFT = -0.17;

/** The 3D ground with the last ball in it, the views of it, and the cheer button. */
export function Replay({ live, id }: { live: LiveState; id: string }) {
  const ground = useRef<GroundHandle>(null);
  const [view, setView] = useState<View>("broadcast");
  const [flat, setFlat] = useState(false);
  const b = live.latest;
  const shots = useMemo(
    () => (view === "top" ? live.balls.filter((x) => x.innings === b?.innings) : undefined),
    [view, live.balls, b?.innings],
  );
  const phone = useMedia("(max-width: 759px)");
  const s = () => ground.current?.get();
  useEffect(() => {
    s()?.setView(view);
    if (view === "model") s()?.setShift(0, 0.03, 1.12);
    else s()?.setShift(0, view === "broadcast" && phone ? LIFT : 0); // the pitch stands clear of the caption
  }, [view, phone]);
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
        onFlat={() => setFlat(true)}
      />
      {shout && view !== "top" && (
        <p key={b!.seq} className={`shout ${b!.isWicket ? "is-out" : ""}`} aria-hidden="true">
          {shout}
        </p>
      )}
      <Caption live={live} beside={view !== "broadcast"} />
      <div className="replay-tools">
        {flat ? (
          <span />
        ) : (
          <div className="switch" role="group" aria-label="View of the ground">
            {VIEWS.map(([v, name]) => (
              <button key={v} type="button" aria-pressed={view === v} onClick={() => setView(v)}>
                {name}
              </button>
            ))}
          </div>
        )}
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
  const send = () => void share(m.title, location.origin + `/match/${id}`);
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
      <button type="button" className="icon-btn not-narrow" aria-label="Share this match" onClick={send}>
        <Icon name="share" />
      </button>
      <Menu label="More" className="icon-btn" button={<Icon name="more" />}>
        <button type="button" className="only-narrow" onClick={send}>
          <Icon name="share" />
          Share this match
        </button>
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

/** Shown across the whole width while the live feed is away. */
function Trouble({ live }: { live: LiveState }) {
  if (live.status !== "offline" && live.status !== "reconnecting") return null;
  return (
    <p className="sb-off">
      <Icon name={live.status === "offline" ? "warn" : "pulse"} />
      {live.status === "offline" ? (
        <span>You're offline. This is the score at {live.savedAt ? timeText(live.savedAt) : "your last visit"}.</span>
      ) : (
        "Reconnecting. You'll get every ball you miss."
      )}
    </p>
  );
}
function State({ live }: { live: LiveState }) {
  if (live.status === "offline" || live.status === "reconnecting") return null;
  if (live.match!.status === "finished") return <p className="sb-state">Finished</p>;
  return (
    <p className="sb-state num">
      <span className="live-dot" />
      <span>
        Live
        {live.fans > 1 && (
          <>
            , {plural(live.fans, "fan")}
            <span className="roomy"> watching</span>
          </>
        )}
      </span>
    </p>
  );
}

/** The whole name where there is room for it, and the way scoreboards shorten it where there isn't: K Vemula. */
const Player = ({ name }: { name: string }) => (
  <>
    <span className="roomy">{name}</span>
    <span className="tight">{name.replace(/^(\S)\S* (?=\S)/, "$1 ")}</span>
  </>
);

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
          <div className="sb-top">
            <p className={`sb-total num ${m.score.runs >= 100 && m.score.wickets === 10 ? "is-long" : ""}`}>
              <b aria-label={`${m.score.runs} for ${m.score.wickets}`}>
                {m.score.runs}
                <i>/</i>
                {m.score.wickets}
              </b>
            </p>
            <div className="sb-side">
              <State live={live} />
              <p className="sb-rate num">
                <span>
                  {oversText(m.score.legalBalls)}
                  <small>overs</small>
                </span>
                <span>
                  {m.score.runRate.toFixed(2)}
                  <small>an over</small>
                </span>
              </p>
            </div>
          </div>
          <p className="sb-say">{standsAt(m, live.latest)}</p>
          {m.status !== "finished" && <OverStrip balls={live.balls} />}
          {m.status !== "finished" && b && (
            <dl className="sb-in">
              {crease.map((x) => (
                <div key={x.id}>
                  <dt>
                    <Player name={x.name} />
                    {x.id === b.batter.id && <span className="sr"> faced the last ball</span>}
                  </dt>
                  <dd className="num">
                    <b>{x.runs}</b> off {x.balls}
                  </dd>
                </div>
              ))}
              {bowler && (
                <div>
                  <dt>
                    <Player name={bowler.name} />
                  </dt>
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
          <div role="status">
            <Trouble live={live} />
          </div>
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
