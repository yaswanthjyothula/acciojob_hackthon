import { useEffect, useState } from "react";
import { useTitle } from "../../lib/hooks.ts";
import { useLive } from "../../lib/live.ts";
import { copy } from "../../lib/share.ts";
import { Link } from "../../ui/bits.tsx";
import { ScoreBar } from "./ScoreBar.tsx";

/**
 * The score for a live stream: one strip along the bottom of a see-through page, made to lie over
 * a camera in OBS. It never shows an error to viewers. If the network drops, the last score stays.
 */
export default function Overlay({ id }: { id: string }) {
  const live = useLive(id);
  const [note, setNote] = useState(false);
  useTitle("Stream overlay | Krikbuzz Live");
  // Streaming software has no mouse, so only a person setting this up in a browser sees the note.
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const moved = () => {
      setNote(true);
      clearTimeout(timer);
      timer = setTimeout(() => setNote(false), 6000);
    };
    document.documentElement.classList.add("see-through");
    addEventListener("pointermove", moved);
    addEventListener("pointerdown", moved);
    return () => {
      clearTimeout(timer);
      document.documentElement.classList.remove("see-through");
      removeEventListener("pointermove", moved);
      removeEventListener("pointerdown", moved);
    };
  }, []);

  return (
    <main className="overlay" id="content">
      {(note || live.status === "missing") && (
        <aside className="ov-note">
          {live.status === "missing" ? (
            <p>There's no match at this address. Check the link in Studio.</p>
          ) : (
            <p>
              <strong>This is the overlay for your stream.</strong> In OBS, add a Browser source with this address, 1920
              wide and 1080 high. The background is see-through there.
            </p>
          )}
          <div className="row">
            <button type="button" className="btn primary" onClick={() => void copy(location.href, "Address copied.")}>
              Copy the address
            </button>
            <Link className="btn quiet" href="/integrations/obs">
              How to set it up
            </Link>
          </div>
        </aside>
      )}
      <ScoreBar live={live} />
    </main>
  );
}
