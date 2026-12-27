import { useSession } from "../../lib/hooks.ts";
import { Link } from "../../ui/bits.tsx";

/** The last thing on a product page: what to do next. */
export function TryBand({
  title = "Score your next match on it",
  text = "Start with a practice match. It takes two minutes, nobody else sees it, and it clears itself away after two days.",
}: {
  title?: string;
  text?: string;
}) {
  const session = useSession();
  return (
    <section className="kit-top try-band">
      <div className="band">
        <h2>{title}</h2>
        <p className="lede">{text}</p>
        <div className="row">
          {session ? (
            <Link className="btn primary big" href="/studio">
              Open Studio
            </Link>
          ) : (
            <Link className="btn primary big" href="/signup">
              Sign up free
            </Link>
          )}
          <Link className="btn quiet big" href="/match/demo">
            Watch the demo
          </Link>
        </div>
      </div>
    </section>
  );
}
