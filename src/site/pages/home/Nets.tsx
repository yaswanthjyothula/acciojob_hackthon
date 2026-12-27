import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { useCalm } from "../../../lib/hooks.ts";
import type { LiveState } from "../../../lib/live.ts";
import { Ground, type GroundHandle } from "../../../three/Ground.tsx";
import type { Shot } from "../../../three/stadium.ts";
import { Mark } from "../../../ui/bits.tsx";

const BEST = "krikbuzz.nets.best";
const shot = (
  runsBat: number,
  angle: number | null,
  distance: number | null,
  out: "bowled" | "caught" | null = null,
): Shot => ({ runsBat, isWicket: !!out, wicketKind: out, extraType: null, length: null, shot: { angle, distance } });

/** What a swing is worth. `late` is seconds after the ideal moment, `power` how fast the swipe was. */
function swing(late: number, angle: number, power: number, straight: boolean): { shot: Shot; said: string } {
  const off = Math.abs(late);
  const when = late < 0 ? "Early" : "Late";
  if (off < 0.055)
    return power > 0.55
      ? { shot: shot(6, angle, 76 + power * 22), said: "Middled it. Six." }
      : { shot: shot(4, angle, 70), said: "Timed perfectly. Four." };
  if (off < 0.12)
    return power > 0.75
      ? { shot: shot(4, angle, 70), said: "Good contact. Four." }
      : { shot: shot(2, angle, 42), said: "Into the gap. Two." };
  if (off < 0.19)
    return Math.random() < 0.3
      ? { shot: shot(0, angle, 34, "caught"), said: `${when} on it, and caught.` }
      : { shot: shot(1, angle, 22), said: `${when}. You get one.` };
  return straight && late > 0
    ? { shot: shot(0, null, null, "bowled"), said: `${when}. Bowled.` }
    : { shot: shot(0, null, null), said: `${when}. Played and missed.` };
}

/** Six balls in the nets. It stays on this device and touches nobody's score. */
export function Nets({ live }: { live: LiveState }) {
  const calm = useCalm();
  const [flat, setFlat] = useState(false);
  const ground = useRef<GroundHandle>(null);
  const box = useRef<HTMLDivElement>(null);
  const [balls, setBalls] = useState<Shot[]>([]);
  const [state, setState] = useState<"idle" | "coming" | "after" | "done">("idle");
  const [said, setSaid] = useState("");
  const [best, setBest] = useState(() => Number(localStorage.getItem(BEST)) || 0);
  const down = useRef<{ x: number; y: number; at: number } | null>(null);
  const line = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const hit = useRef(false);
  useEffect(() => () => clearTimeout(timer.current), []);
  const runs = balls.reduce((t, b) => t + b.runsBat, 0);
  const s = () => ground.current?.get();

  function next(faced: Shot[]) {
    if (faced.length === 6 || faced.at(-1)?.isWicket) {
      const total = faced.reduce((t, b) => t + b.runsBat, 0);
      if (total > best) {
        setBest(total);
        try {
          localStorage.setItem(BEST, String(total));
        } catch {
          /* private mode */
        }
      }
      return setState("done");
    }
    hit.current = false;
    line.current = (Math.random() - 0.4) * 0.7;
    const seconds = 0.95 + Math.random() * 0.35;
    s()?.feed(seconds, line.current, 1.5 + Math.random() * 5);
    setState("coming");
    timer.current = setTimeout(
      () => {
        if (!hit.current)
          settle(
            shot(0, null, null, Math.abs(line.current) < 0.16 ? "bowled" : null),
            Math.abs(line.current) < 0.16 ? "Straight through you. Bowled." : "Left alone.",
            faced,
          );
      },
      (seconds + 0.75) * 1000,
    );
  }
  function settle(b: Shot, words: string, faced: Shot[]) {
    clearTimeout(timer.current);
    const all = [...faced, b];
    setBalls(all);
    setSaid(words);
    setState("after");
    timer.current = setTimeout(() => next(all), 2300);
  }
  function play(angle: number, power: number) {
    const late = s()?.timing();
    if (state !== "coming" || hit.current || late === null || late === undefined || late < -0.55) return;
    hit.current = true;
    const r = swing(late, (angle + 360) % 360, power, Math.abs(line.current) < 0.16);
    s()?.strike(r.shot);
    navigator.vibrate?.(r.shot.runsBat >= 4 ? [10, 30, 20] : 12);
    settle(r.shot, r.said, balls);
  }
  const start = () => {
    setBalls([]);
    setSaid("");
    setState("after");
    box.current?.focus({ preventScroll: true });
    timer.current = setTimeout(() => next([]), 700);
  };
  const press = (e: PointerEvent) => {
    down.current = { x: e.clientX, y: e.clientY, at: performance.now() };
  };
  const swipe = (e: PointerEvent) => {
    const d = down.current;
    if (!d) return;
    const dx = e.clientX - d.x;
    const dy = e.clientY - d.y;
    const far = Math.hypot(dx, dy);
    if (far < 26) return;
    down.current = null;
    play((Math.atan2(dx, -dy) * 180) / Math.PI, Math.min(1, far / Math.max(16, performance.now() - d.at) / 1.4));
  };
  const lift = () => {
    if (down.current) {
      down.current = null;
      play((Math.random() - 0.5) * 50, 0.5);
    }
  };
  const key = (e: KeyboardEvent) => {
    const a = { " ": 0, ArrowUp: 0, ArrowRight: 75, ArrowLeft: 285, ArrowDown: 160 }[e.key];
    if (a === undefined || e.target !== box.current) return;
    e.preventDefault();
    play(a + (Math.random() - 0.5) * 30, 0.8);
  };

  if (calm || flat)
    return (
      <p className="hint">
        {calm ? "Your device asks for less motion" : "This browser can't draw in 3D"}, so the nets are closed.
        Everything else on this page works without it.
      </p>
    );
  return (
    <div className="nets">
      <div
        className="nets-view"
        ref={box}
        tabIndex={0}
        role="application"
        aria-label="Batting nets. Press space or an arrow key as the ball arrives."
        onPointerDown={press}
        onPointerMove={swipe}
        onPointerUp={lift}
        onPointerCancel={() => {
          down.current = null;
        }}
        onKeyDown={key}
      >
        <Ground
          ref={ground}
          view="bat"
          match={live.match}
          label="The view from behind the batter"
          onFlat={() => setFlat(true)}
        />
        {(state === "idle" || state === "done") && (
          <div className="nets-over">
            <p>
              {state === "done" ? (
                <>
                  <strong className="num">{runs}</strong> off {balls.length}
                  {runs && runs >= best ? ", your best yet" : best ? `. Your best is ${best}` : ""}
                </>
              ) : (
                "Swipe where you want to hit it, as the ball arrives."
              )}
            </p>
            <button type="button" className="btn kit big" onClick={start}>
              {state === "done" ? "Face another over" : "Face an over"}
            </button>
          </div>
        )}
        {state !== "idle" && state !== "done" && (
          <p className="nets-said" role="status">
            {state === "coming" && !balls.length ? "Swipe as it reaches you" : said}
          </p>
        )}
      </div>
      <div className="nets-foot">
        <ol className="strip" aria-label="Your over">
          {balls.map((b, i) => (
            <li key={i}>
              <Mark ball={{ ...b, runs: b.runsBat }} />
            </li>
          ))}
          {Array.from({ length: 6 - balls.length }, (_, i) => (
            <li key={`e${i}`} aria-hidden="true">
              <span className="mark empty" />
            </li>
          ))}
        </ol>
        <p className="num">
          <b>{runs}</b> off {balls.length}
        </p>
      </div>
    </div>
  );
}
