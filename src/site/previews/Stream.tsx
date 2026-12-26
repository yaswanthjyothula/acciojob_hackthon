import { ScoreBar } from "../../fan/overlay/ScoreBar.tsx";
import type { LiveState } from "../../lib/live.ts";
import { Ground } from "../../three/Ground.tsx";

/** A pretend stream: the 3D ground stands in for the camera, and the real overlay lies on top. */
export const Stream = ({ live }: { live: LiveState }) => (
  <figure className="stream">
    <div className="stream-view">
      <Ground view="arm" match={live.match} latest={live.latest} label="A camera view from behind the bowler" />
      <ScoreBar live={live} />
      <span className="stream-live">Live</span>
    </div>
    <figcaption>
      The strip is the real overlay, showing the demo match. Your camera goes where the 3D ground is.
    </figcaption>
  </figure>
);
