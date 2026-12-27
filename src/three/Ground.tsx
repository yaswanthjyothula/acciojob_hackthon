import { useEffect, useEffectEvent, useImperativeHandle, useRef, useState, type ReactNode, type Ref } from "react";
import "../styles/ground.css";
import { chase, oversWords } from "../../shared/cricket.ts";
import type { Ball, MatchInfo } from "../../shared/types.ts";
import { inkOn } from "../lib/kit.ts";
import type { Board, Stadium, View } from "./stadium.ts";

export type GroundHandle = { get(): Stadium | null };
interface Props {
  view: View;
  match?: MatchInfo | null;
  latest?: Ball | null;
  shots?: Ball[];
  label: string;
  ref?: Ref<GroundHandle>;
  onReady?(s: Stadium): void;
  /** This browser has no WebGL, so there is a picture of the ground instead, and nothing to steer. */
  onFlat?(): void;
  children?: ReactNode;
}

/** What the big screen in the ground says. */
function boardOf(m: MatchInfo): Board {
  const c = chase(m.score, m.overs);
  const need = c && !m.result && m.status !== "finished";
  return {
    team: m.batting.short,
    score: `${m.score.runs}/${m.score.wickets}`,
    line: m.result ?? (need ? `Need ${c.need} off ${c.ballsLeft}` : oversWords(m.score.legalBalls)),
    colour: m.batting.colour,
    ink: inkOn(m.batting.colour),
  };
}

/** Loads three.js only when a ground is on the page, and shows a picture of the same ground if WebGL is missing. */
export function Ground({ view, match, latest, shots, label, ref, onReady, onFlat, children }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const stadium = useRef<Stadium | null>(null);
  const [state, setState] = useState<"loading" | "ready" | "failed">("loading");
  useImperativeHandle(ref, () => ({ get: () => stadium.current }), []);

  const ready = useEffectEvent((s: Stadium) => {
    setState("ready");
    onReady?.(s);
  });
  const fail = useEffectEvent(() => {
    setState("failed");
    onFlat?.();
  });
  useEffect(() => {
    let gone = false;
    import("./stadium.ts")
      .then(({ Stadium }) => {
        if (gone || !canvas.current) return;
        const s = (stadium.current = new Stadium(canvas.current, view));
        if (import.meta.env.DEV) Object.assign(window, { [view === "bat" ? "nets" : "stadium"]: s });
        ready(s);
      })
      .catch(() => {
        if (!gone) fail();
      });
    return () => {
      gone = true;
      stadium.current?.dispose();
      stadium.current = null;
    };
  }, [view]);

  const batting = match?.batting.colour;
  const bowling = match?.bowling.colour;
  const seq = latest?.seq;
  useEffect(() => {
    if (batting && bowling) stadium.current?.setTeams(batting, bowling);
  }, [batting, bowling, state]);
  useEffect(() => {
    if (match) stadium.current?.setBoard(boardOf(match));
  }, [match, state]);
  useEffect(() => {
    if (shots) stadium.current?.setShots(shots);
  }, [shots, state]);
  const bowl = useEffectEvent(() => {
    if (latest) stadium.current?.bowl(latest);
  });
  useEffect(() => bowl(), [seq, state]);

  return (
    <div className="ground" data-state={state}>
      <canvas ref={canvas} role="img" aria-label={label} hidden={state === "failed"} />
      {state === "failed" && <img className="ground-still" src="/ground.webp" alt="A cricket ground full of fans" />}
      {children}
    </div>
  );
}
