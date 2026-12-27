import { useEffect, useEffectEvent, useState } from "react";
import { canSpeak, commentate, hush } from "../../lib/device.ts";
import type { LiveState } from "../../lib/live.ts";
import { Icon } from "../../ui/icons.tsx";
import { Writer } from "../parts/Feed.tsx";

/**
 * The commentator's words over the picture, like captions on TV, and out loud for anyone who would rather
 * listen. `beside` is for views that fill the picture: there, a phone leaves it out.
 */
export function Caption({ live, beside }: { live: LiveState; beside: boolean }) {
  const [aloud, setAloud] = useState(false);
  const recent = live.balls.slice(-10);
  // The newest ball has had no time to get its AI line yet, so this is usually the one or two before it.
  const b = recent.findLast((x) => x.commentarySource !== "auto") ?? recent.at(-1);
  const speak = useEffectEvent(() => {
    if (aloud && b) commentate(b.commentary, b.isWicket || b.runsBat === 6);
  });
  useEffect(() => speak(), [aloud, b?.seq]);
  useEffect(() => hush, []);
  if (!b) return null;
  return (
    <div className={`caption ${beside ? "is-beside" : ""}`}>
      <p key={b.seq} aria-hidden="true">
        <b className="num">{b.overText}</b> {b.commentary}
        <Writer ball={b} />
      </p>
      {canSpeak && (
        <button
          type="button"
          className="icon-btn"
          aria-pressed={aloud}
          aria-label="Read the commentary aloud"
          onClick={() => {
            if (aloud) hush();
            setAloud(!aloud);
          }}
        >
          <Icon name="sound" />
        </button>
      )}
    </div>
  );
}
