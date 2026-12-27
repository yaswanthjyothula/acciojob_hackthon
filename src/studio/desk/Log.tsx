import { useState } from "react";
import { autoCommentary } from "../../../shared/auto-commentary.ts";
import type { Desk, DeskBall } from "../../../shared/desk.ts";
import { Mark, plural } from "../../ui/bits.tsx";
import { Icon } from "../../ui/icons.tsx";
import { Menu } from "../../ui/Menu.tsx";
import { Sheet } from "../../ui/Sheet.tsx";
import { BallDetail } from "./LastBall.tsx";
import type { Detail } from "./store.ts";

/** Every ball of the innings, newest first, one over at a time. Any of them can be described better, or gone back to. */
export function Log({
  desk,
  sent,
  canScore,
  save,
  rewind,
}: {
  desk: Desk;
  /** The newest ball the server has. */
  sent: number;
  canScore: boolean;
  save(seq: number, d: Detail): Promise<string | null>;
  rewind(n: number): void;
}) {
  const [editing, setEditing] = useState<number | null>(null);
  const [back, setBack] = useState<DeskBall | null>(null);
  const balls = desk.balls.filter((b) => b.innings === desk.innings);
  const overs = [...new Set(balls.map((b) => b.over))].reverse();
  const open = balls.find((b) => b.seq === editing);
  const n = back ? balls.filter((b) => b.seq >= back.seq).length : 0;
  if (!balls.length) return <p className="empty">Nothing bowled yet. Each ball you score appears here.</p>;
  return (
    <div className="log">
      {overs.map((o) => {
        const list = balls.filter((b) => b.over === o);
        const last = list.at(-1)!;
        return (
          <section key={o} aria-label={`Over ${o}`}>
            <h3>
              <span>Over {o}</span>
              <span className="num">
                {plural(
                  list.reduce((t, b) => t + b.runs, 0),
                  "run",
                )}
              </span>
              <span className="num">
                {last.score.runs}/{last.score.wickets}
              </span>
            </h3>
            <ol>
              {[...list].reverse().map((b) => (
                <li key={b.seq} className={b.seq > sent ? "unsent" : ""}>
                  <span className="when num">{b.overText}</span>
                  <Mark ball={b} />
                  <p>
                    <strong>
                      {b.bowler.name} to {b.batter.name}
                    </strong>{" "}
                    {b.aiCommentary ?? autoCommentary(b)}
                    {b.seq > sent && <em> Waiting to send</em>}
                  </p>
                  {canScore && (
                    <Menu label={`Change ball ${b.overText}`} className="icon-btn" button={<Icon name="more" />}>
                      <button type="button" onClick={() => setEditing(b.seq)}>
                        <Icon name="pencil" />
                        Add detail
                      </button>
                      <button type="button" onClick={() => setBack(b)}>
                        <Icon name="undo" />
                        Take back to here
                      </button>
                    </Menu>
                  )}
                </li>
              ))}
            </ol>
          </section>
        );
      })}
      {open && (
        <Sheet title={`Ball ${open.overText}`} onClose={() => setEditing(null)}>
          <BallDetail key={open.seq} ball={open} save={(d) => save(open.seq, d)} first />
        </Sheet>
      )}
      {back && (
        <Sheet title="Take back to here?" onClose={() => setBack(null)}>
          <p>
            This takes back <strong>{plural(n, "ball")}</strong>, from {back.overText} to the latest one. You then score{" "}
            {n === 1 ? "it" : "them"} again. Fans see their scores correct themselves, and the change is kept in the
            activity log.
          </p>
          <div className="sheet-foot">
            <button type="button" className="btn quiet" onClick={() => setBack(null)}>
              Keep them
            </button>
            <button
              type="button"
              className="btn danger"
              onClick={() => {
                rewind(n);
                setBack(null);
              }}
            >
              Take back {plural(n, "ball")}
            </button>
          </div>
        </Sheet>
      )}
    </div>
  );
}
