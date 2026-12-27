import "../../styles/pages.css";
import { Link } from "../../ui/bits.tsx";
import { Headline } from "../../ui/Headline.tsx";
import { Icon } from "../../ui/icons.tsx";

const PLACES = [
  ["/", "home", "Home", "The live match and what this is"],
  ["/matches", "live", "Matches", "What's on, and the results"],
  ["/docs", "list", "Docs", "The feed, the API and webhooks"],
  ["/support", "ask", "Support", "Tell us what you were looking for"],
] as const;

/** For an address that leads nowhere. */
export default function NotFound() {
  return (
    <main id="content" className="lost" tabIndex={-1}>
      <div className="band">
        <Headline lines={["That one", "went wide"]} />
        <p className="lede">There's no page at this address. It may have moved, or the link may be missing a piece.</p>
        <ul className="places">
          {PLACES.map(([href, icon, name, about]) => (
            <li key={href}>
              <Link href={href}>
                <Icon name={icon} />
                <span>
                  <strong>{name}</strong>
                  {about}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </div>
    </main>
  );
}
