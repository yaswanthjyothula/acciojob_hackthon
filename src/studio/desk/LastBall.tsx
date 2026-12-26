import { useEffect, useRef, useState, type PointerEvent } from "react";
import type { DeskBall } from "../../../shared/desk.ts";
import { ballWords } from "../../../shared/cricket.ts";
import { toast } from "../../lib/hooks.ts";
import { Mark } from "../../ui/bits.tsx";
import type { Detail } from "./store.ts";

/** Where the striker stands on the map, in metres from the middle of the ground. The bowler runs in from the top. */
const STRIKER = 10;
const ROPE = 68;
export const AREAS: [string, number][] = [
  ["Straight", 0],
  ["Mid-off", 45],
  ["Covers", 92],
  ["Point", 132],
  ["Behind the keeper", 180],
  ["Fine leg", 228],
  ["Square leg", 268],
  ["Midwicket", 312],
];
const areaOf = (angle: number) =>
  AREAS.reduce((best, a) => {
    const far = (x: number) => Math.min(Math.abs(angle - x), 360 - Math.abs(angle - x));
    return far(a[1]) < far(best[1]) ? a : best;
  })[0];

/** Tap where the ball went. A list of areas does the same for a keyboard or a screen reader. */
export function Field({
  angle,
  distance,
  onPick,
  disabled,
}: {
  angle: number | null;
  distance: number | null;
  onPick(angle: number | null, distance: number | null): void;
  disabled?: boolean;
}) {
  const at = (e: PointerEvent<SVGSVGElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    const x = ((e.clientX - box.left) / box.width - 0.5) * 176;
    const y = ((e.clientY - box.top) / box.height - 0.5) * 176 - STRIKER;
    onPick(Math.round((Math.atan2(x, -y) * 180) / Math.PI + 360) % 360, Math.min(150, Math.round(Math.hypot(x, y))));
  };
  const rad = ((angle ?? 0) * Math.PI) / 180;
  const far = distance ?? 60;
  const x = Math.sin(rad) * far;
  const y = STRIKER - Math.cos(rad) * far;
  return (
    <div className="field-map">
      <svg viewBox="-88 -88 176 176" aria-hidden="true" onPointerDown={disabled ? undefined : at}>
        <circle r="87" className="stand" />
        <circle r={ROPE} className="turf" />
        <circle r="30" cy="0" className="ring" />
        <rect x="-2.6" y="-11" width="5.2" height="22" rx="1" className="pitch" />
        <text y="-73">Bowler&#8217;s end</text>
        <text y="80">Keeper</text>
        <text x="-76" className="side" transform="rotate(-90 -76 0)" y="0">
          Leg side
        </text>
        <text x="76" className="side" transform="rotate(90 76 0)" y="0">
          Off side
        </text>
        {angle !== null && (
          <>
            <line x1="0" y1={STRIKER} x2={x} y2={y} className="shot" />
            <circle cx={x} cy={y} r="4.5" className="land" />
          </>
        )}
        <circle cy={STRIKER} r="3" className="bat" />
      </svg>
      <label className="field compact">
        <span className="sr">Direction</span>
        <select
          value={angle === null ? "" : areaOf(angle)}
          disabled={disabled}
          onChange={(e) => {
            const a = AREAS.find(([n]) => n === e.target.value);
            onPick(a ? a[1] : null, a ? (distance ?? 60) : null);
          }}
        >
          <option value="">Where did it go?</option>
          {AREAS.map(([n]) => (
            <option key={n}>{n}</option>
          ))}
        </select>
      </label>
    </div>
  );
}

const LENGTHS = ["yorker", "full", "good length", "short"];

/** Extra detail about a ball that has already gone live. Everything here is optional. */
export function BallDetail({
  ball,
  save,
  first,
}: {
  ball: DeskBall;
  save(d: Detail): Promise<string | null>;
  first?: boolean;
}) {
  const [words, setWords] = useState(ball.commentaryBy === "scorer" ? (ball.aiCommentary ?? "") : "");
  const [speed, setSpeed] = useState(ball.speed ? String(ball.speed) : "");
  const dirty = useRef(false);
  useEffect(() => {
    dirty.current = false;
    setWords(ball.commentaryBy === "scorer" ? (ball.aiCommentary ?? "") : "");
    setSpeed(ball.speed ? String(ball.speed) : "");
  }, [ball.seq]);
  const send = async (d: Detail) => {
    const no = await save(d);
    if (no) toast(no, "bad");
  };
  const wordsDone = () => {
    if (dirty.current) {
      dirty.current = false;
      void send({ commentary: words.trim() });
    }
  };
  const speedDone = () => {
    const n = speed ? Math.round(Number(speed)) : null;
    if (n !== ball.speed) {
      if (n !== null && !(n >= 30 && n <= 180)) return toast("Speed is from 30 to 180 km/h.", "bad");
      void send({ speed: n });
    }
  };
  return (
    <section className="last-ball" aria-label="About this ball">
      {first && (
        <p className="last-line">
          <Mark ball={ball} />
          <span>
            <strong>
              {ball.bowler.name} to {ball.batter.name}
            </strong>
            , {ballWords(ball)}. <span className="muted">Already live. Add more if you have a second.</span>
          </span>
        </p>
      )}
      <Field
        angle={ball.shot.angle}
        distance={ball.shot.distance}
        onPick={(angle, distance) => void send({ angle, distance })}
      />
      <div className="last-fields">
        <fieldset>
          <legend className="label">Length</legend>
          <div className="chips">
            {LENGTHS.map((l) => (
              <button
                key={l}
                type="button"
                className="chip"
                aria-pressed={ball.length === l}
                onClick={() => void send({ length: ball.length === l ? null : l })}
              >
                {l[0]!.toUpperCase() + l.slice(1)}
              </button>
            ))}
          </div>
        </fieldset>
        <label className="field compact">
          Speed, km/h
          <input
            inputMode="numeric"
            value={speed}
            maxLength={3}
            placeholder="Not measured"
            onChange={(e) => setSpeed(e.target.value.replace(/\D/g, ""))}
            onBlur={speedDone}
            onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
          />
        </label>
        <label className="field compact">
          Your own words
          <textarea
            rows={2}
            maxLength={240}
            value={words}
            placeholder="Leave empty and the commentary writes itself"
            onChange={(e) => {
              dirty.current = true;
              setWords(e.target.value);
            }}
            onBlur={wordsDone}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                e.currentTarget.blur();
              }
            }}
          />
        </label>
      </div>
    </section>
  );
}
