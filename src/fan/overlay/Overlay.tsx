import { useEffect, useState } from "react";
import "../../styles/overlay.css";
import { oversText } from "../../../shared/cricket.ts";
import { useTitle } from "../../lib/hooks.ts";
import { useLive } from "../../lib/live.ts";
import { copy } from "../../lib/share.ts";
import { Crest, Link, OverStrip } from "../../ui/bits.tsx";
import { standsAt } from "../parts/standsAt.ts";

/**
 * The score for a live stream: one strip along the bottom of a see-through page, made to lie over
 * a camera in OBS. It never shows an error to viewers. If the network drops, the last score stays.
 */
export default function Overlay({ id }: { id: string }) {
  const live = useLive(id), m = live.match, b = m && live.latest?.innings === m.innings ? live.latest : null;
  const card = m && live.innings.find((c) => c.innings === m.innings);
  const crease = card?.batters.filter((x) => !x.out && (x.id === b?.batter.id || x.id === b?.nonStriker.id)) ?? [], bowler = card?.bowlers.find((x) => x.id === b?.bowler.id);
  const shout = b?.isWicket ? "Out" : b?.runsBat === 6 ? "Six" : b?.runsBat === 4 ? "Four" : "";
  const [note, setNote] = useState(false);
  useTitle("Stream overlay | Krikbuzz Live");
  // Streaming software has no mouse, so only a person setting this up in a browser sees the note.
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const moved = () => { setNote(true); clearTimeout(timer); timer = setTimeout(() => setNote(false), 6000); };
    document.documentElement.classList.add("see-through");
    addEventListener("pointermove", moved); addEventListener("pointerdown", moved);
    return () => { clearTimeout(timer); document.documentElement.classList.remove("see-through"); removeEventListener("pointermove", moved); removeEventListener("pointerdown", moved); };
  }, []);

  return (
    <main className="overlay" id="content">
      {(note || live.status === "missing") && <aside className="ov-note">
        {live.status === "missing" ? <p>There's no match at this address. Check the link in Studio.</p> : <p><strong>This is the overlay for your stream.</strong> In OBS, add a Browser source with this address, 1920 wide and 1080 high. The background is see-through there.</p>}
        <div className="row"><button type="button" className="btn primary" onClick={() => void copy(location.href, "Address copied.")}>Copy the address</button><Link className="btn quiet" href="/integrations/obs">How to set it up</Link></div>
      </aside>}
      {m && <section className="ov" aria-label="Live score">
        <div className="ov-score"><Crest team={m.batting} /><p><b className="num">{m.score.runs}<i>/</i>{m.score.wickets}</b><span className="num">{oversText(m.score.legalBalls)} overs</span></p></div>
        <dl className="ov-in">{crease.map((x) => <div key={x.id} className={x.id === b?.batter.id ? "is-facing" : ""}><dt>{x.name}</dt><dd className="num"><b>{x.runs}</b> {x.balls}</dd></div>)}</dl>
        <div className="ov-bowl">{bowler && <p><span>{bowler.name}</span><b className="num">{bowler.wickets}/{bowler.runs}</b></p>}{m.status !== "finished" && <OverStrip balls={live.balls} />}</div>
        <p className="ov-say">{standsAt(m, live.latest)}</p>
        {shout && live.status === "live" && <p key={b!.seq} className={`ov-shout ${b!.isWicket ? "is-out" : ""}`} aria-hidden="true">{shout}</p>}
      </section>}
    </main>
  );
}
