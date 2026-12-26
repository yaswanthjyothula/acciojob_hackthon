import { useEffect, useImperativeHandle, useRef, useState, type Ref } from "react";
import type { Ball } from "../../shared/types.ts";
import type { Stadium, View } from "./stadium.ts";

export type GroundHandle = { get(): Stadium | null };

interface Props { view: View; latest: Ball | null; shots?: Ball[]; batting?: string; bowling?: string; label: string; ref?: Ref<GroundHandle>; onReady?(s: Stadium): void }

/** Loads three.js only when a ground is on the page, and leaves a painted dusk behind if WebGL is missing. */
export function Ground({ view, latest, shots, batting, bowling, label, ref, onReady }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const stadium = useRef<Stadium | null>(null);
  const [state, setState] = useState<"loading" | "ready" | "failed">("loading");
  useImperativeHandle(ref, () => ({ get: () => stadium.current }), []);

  useEffect(() => {
    let gone = false;
    import("./stadium.ts").then(({ Stadium }) => {
      if (gone || !canvas.current) return;
      const s = (stadium.current = new Stadium(canvas.current, view));
      if (import.meta.env.DEV) (window as any).stadium = s;
      setState("ready");
      onReady?.(s);
    }).catch(() => { if (!gone) setState("failed"); });
    return () => { gone = true; stadium.current?.dispose(); stadium.current = null; };
  }, []);

  useEffect(() => { if (batting && bowling) stadium.current?.setTeams(batting, bowling); }, [batting, bowling, state]);
  useEffect(() => { if (shots) stadium.current?.setShots(shots); }, [shots, state]);
  const seq = latest?.seq;
  useEffect(() => { if (latest) stadium.current?.bowl(latest); }, [seq, state]);

  return (
    <div className="ground" data-state={state}>
      <canvas ref={canvas} role="img" aria-label={label} />
      {state === "failed" && <p className="ground-note">This browser can't draw the 3D ground. Everything else works as normal.</p>}
    </div>
  );
}
