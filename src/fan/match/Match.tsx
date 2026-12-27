import { useEffect, useEffectEvent, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import "../../styles/fan.css";
import "../../styles/match.css";
import type { Ball } from "../../../shared/types.ts";
import { ballWords } from "../../../shared/cricket.ts";
import { toast, useMedia, useTitle } from "../../lib/hooks.ts";
import { paintBar } from "../../lib/kit.ts";
import { useLive } from "../../lib/live.ts";
import { Bones, Link, Message, plural, Wordmark } from "../../ui/bits.tsx";
import { Icon, type IconName } from "../../ui/icons.tsx";
import { Ask } from "../parts/Ask.tsx";
import { Chat } from "../parts/Chat.tsx";
import { openOver, usePredictions } from "../parts/Predict.tsx";
import { Before } from "./Before.tsx";
import { CardPanel } from "./Card.tsx";
import { Commentary } from "./Commentary.tsx";
import { PredictPanel } from "./PredictPanel.tsx";
import { Scoreboard, SlimScore } from "./Scoreboard.tsx";

const TABS = [
  ["live", "Live", "live"],
  ["card", "Card", "card"],
  ["predict", "Predict", "predict"],
  ["chat", "Chat", "chat"],
  ["ask", "Ask", "ask"],
] as const satisfies readonly (readonly [string, string, IconName])[];
type Tab = (typeof TABS)[number][0];

/** Speaks the moments that matter. Reading out every ball, every few seconds, would drown a screen reader. */
function Announcer({ latest }: { latest: Ball | null }) {
  const [text, setText] = useState("");
  const announce = useEffectEvent(() => {
    if (!latest) return;
    const score = `${latest.batting} ${latest.score.runs} for ${latest.score.wickets}.`;
    if (latest.isWicket || latest.runsBat >= 4) setText(`${latest.commentary} ${score}`);
    else if (latest.overDone) setText(`End of over ${latest.over}. ${score}`);
  });
  useEffect(() => announce(), [latest?.seq]);
  return (
    <p className="sr" role="status">
      {text}
    </p>
  );
}

export default function Match({ id }: { id: string }) {
  const live = useLive(id);
  const wide = useMedia("(min-width: 1080px)");
  const [tab, setTab] = useState<Tab>("live");
  const { mine, load } = usePredictions(live);
  const m = live.match;
  const read = useRef(0);
  const main = useRef<HTMLElement>(null);
  useTitle(
    m
      ? (m.status === "scheduled"
          ? `${m.home.name} v ${m.away.name}`
          : `${m.batting.short} ${m.score.runs}/${m.score.wickets} (${m.score.overs}) v ${m.bowling.short}`) +
          " | Krikbuzz Live"
      : "Krikbuzz Live",
  );
  const kit = m?.batting.colour;
  useEffect(() => {
    if (kit) paintBar(kit);
    return () => paintBar("#ffffff");
  }, [kit]);
  useEffect(() => {
    if (live.caughtUp) toast(`You're back. ${plural(live.caughtUp.count, "missed ball")} filled in, in order.`, "good");
  }, [live.caughtUp]);
  useEffect(() => {
    if (live.corrected) {
      const b = live.corrected.ball;
      toast(`Correction: the scorer took back ball ${b.overText} (${ballWords(b)}).`);
    }
  }, [live.corrected]);
  if (tab === "chat" || wide) read.current = live.chat.at(-1)?.id ?? 0;

  if (live.status === "missing")
    return (
      <Message title="There's no match here">
        <p>The link may be old, or the match was taken down. The demo match is always on.</p>
        <Link className="btn primary" href="/match/demo">
          Watch the live match
        </Link>
      </Message>
    );
  if (!m)
    return live.status === "offline" ? (
      <Message title="You're offline">
        <p>Open a match once while you're connected, and its scorecard is saved on this device for next time.</p>
        <button type="button" className="btn primary" onClick={() => location.reload()}>
          Try again
        </button>
      </Message>
    ) : (
      <div className="match" aria-busy="true">
        <header className="sb on-kit">
          <div className="sb-bar">
            <Wordmark />
          </div>
          <div className="sb-main">
            <h1 className="sr">Live match</h1>
            <p className="sr" role="status">
              Loading the match
            </p>
          </div>
        </header>
        <main id="content" className="cols">
          <section className="panel">
            <Bones n={8} />
          </section>
        </main>
      </div>
    );
  if (m.status === "scheduled" && !live.balls.length) return <Before live={live} id={id} />;

  const panel: Record<Tab, ReactNode> = {
    live: <Commentary live={live} />,
    card: (
      <>
        <CardPanel live={live} />
        {m.mode === "auto" && m.fixture > 1 && (
          <p className="hint">
            <Link className="link" href={`/match/${id}/${m.fixture - 1}`}>
              See the scorecard of the last match
            </Link>
          </p>
        )}
      </>
    ),
    predict: <PredictPanel live={live} mine={mine} reload={load} />,
    chat: (
      <>
        <h2>Fan chat</h2>
        <Chat live={live} />
      </>
    ),
    ask: (
      <>
        <h2>Ask the match</h2>
        <Ask matchId={id} />
      </>
    ),
  };
  const next = openOver(m);
  const waiting =
    m.status !== "finished" &&
    !!next &&
    !mine.some((p) => p.fixture === m.fixture && p.innings === next.innings && p.over === next.over);
  const dot: Partial<Record<Tab, string>> = {
    ...(waiting ? { predict: "an over is open" } : {}),
    ...(read.current && (live.chat.at(-1)?.id ?? 0) > read.current ? { chat: "new messages" } : {}),
  };
  const open = (t: Tab) => {
    setTab(t);
    scrollTo({ top: 0 });
  };
  const arrows = (e: KeyboardEvent) => {
    const by = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
    const keys = TABS.map(([t]) => t);
    if (!by) return;
    const to = keys[(keys.indexOf(tab) + by + keys.length) % keys.length]!;
    open(to);
    document.getElementById(`tab-${to}`)?.focus();
  };

  return (
    <>
      <div className={`match ${wide ? "" : "has-tabs"}`}>
        <a className="skip" href="#content">
          Skip to the match
        </a>
        <Scoreboard live={live} id={id} ground={wide || tab === "live"} />
        <SlimScore live={live} />
        <Announcer latest={live.latest} />
        {wide ? (
          <main id="content" ref={main} className="cols three-up" tabIndex={-1}>
            <div>
              <section className="panel">{panel.live}</section>
            </div>
            <div>
              <section className="panel">{panel.predict}</section>
              <section className="panel">{panel.card}</section>
            </div>
            <div>
              <section className="panel">{panel.ask}</section>
              <section className="panel">{panel.chat}</section>
            </div>
          </main>
        ) : (
          <main id="content" ref={main} className="cols" tabIndex={-1}>
            {TABS.map(([t]) => (
              <section
                key={t}
                id={`panel-${t}`}
                role="tabpanel"
                aria-labelledby={`tab-${t}`}
                hidden={tab !== t}
                className="panel"
              >
                {(tab === t || t === "chat" || t === "ask") && panel[t]}
              </section>
            ))}
          </main>
        )}
      </div>
      {!wide && (
        <nav className="tab-bar has-tabs" aria-label="Match sections">
          <div role="tablist" aria-label="Match sections" onKeyDown={arrows}>
            {TABS.map(([t, name, icon]) => (
              <button
                key={t}
                type="button"
                id={`tab-${t}`}
                role="tab"
                aria-selected={tab === t}
                aria-controls={`panel-${t}`}
                tabIndex={tab === t ? 0 : -1}
                onClick={() => open(t)}
              >
                <Icon name={icon} />
                {name}
                {dot[t] && tab !== t && (
                  <i>
                    <span className="sr">, {dot[t]}</span>
                  </i>
                )}
              </button>
            ))}
          </div>
        </nav>
      )}
    </>
  );
}
