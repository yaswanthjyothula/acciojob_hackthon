import { useEffect, useImperativeHandle, useRef, useState, type ReactNode, type Ref } from "react";
import "../styles/ground.css";
import { chase, oversWords } from "../../shared/cricket.ts";
import type { Ball, MatchInfo } from "../../shared/types.ts";
import { kitStyle } from "../lib/kit.ts";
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
  children?: ReactNode;
}

/** What the big screen in the ground says. */
export function boardOf(m: MatchInfo): Board {
  const c = chase(m.score, m.overs);
  const need = c && !m.result && m.status !== "finished";
  return {
    team: m.batting.short,
    score: `${m.score.runs}/${m.score.wickets}`,
    line: m.result ?? (need ? `Need ${c.need} off ${c.ballsLeft}` : oversWords(m.score.legalBalls)),
    colour: m.batting.colour,
    ink: (kitStyle(m.batting.colour) as any)["--kit-ink"],
  };
}

/** Loads three.js only when a ground is on the page, and leaves a painted one behind if WebGL is missing. */
export function Ground({ view, match, latest, shots, label, ref, onReady, children }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const stadium = useRef<Stadium | null>(null);
  const [state, setState] = useState<"loading" | "ready" | "failed">("loading");
  useImperativeHandle(ref, () => ({ get: () => stadium.current }), []);

  useEffect(() => {
    let gone = false;
    import("./stadium.ts")
      .then(({ Stadium }) => {
        if (gone || !canvas.current) return;
        const s = (stadium.current = new Stadium(canvas.current, view));
        if (import.meta.env.DEV) (window as any)[view === "bat" ? "nets" : "stadium"] = s;
        setState("ready");
        onReady?.(s);
      })
      .catch(() => {
        if (!gone) setState("failed");
      });
    return () => {
      gone = true;
      stadium.current?.dispose();
      stadium.current = null;
    };
  }, []);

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
  useEffect(() => {
    if (latest) stadium.current?.bowl(latest);
  }, [seq, state]);

  return (
    <div className="ground" data-state={state}>
      <canvas ref={canvas} role="img" aria-label={label} />
      {state === "failed" && (
        <div className="ground-flat" role="img" aria-label={label}>
          <p>This browser can't draw the 3D ground. Everything else works as normal.</p>
        </div>
      )}
      {children}
    </div>
  );
}
