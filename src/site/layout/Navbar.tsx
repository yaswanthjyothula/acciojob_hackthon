import { useEffect, useState } from "react";
import { useBoard } from "../../lib/board.ts";
import { useSession } from "../../lib/hooks.ts";
import { Link, usePath } from "../../lib/nav.tsx";
import { Account } from "../../ui/Auth.tsx";
import { Wordmark } from "../../ui/bits.tsx";
import { Icon } from "../../ui/icons.tsx";
import { Menu } from "../../ui/Menu.tsx";
import { SOLUTIONS } from "../content/solutions.ts";

const LINKS = [
  ["/matches", "Matches"],
  ["/features", "Features"],
  ["/integrations", "Integrations"],
  ["/docs", "Docs"],
] as const;

/** The match that is always on, with its score, one press away on every page. Nobody has to log in to watch it. */
function Demo({ size = "" }: { size?: "" | "big" }) {
  const m = useBoard()?.[0];
  return (
    <Link href="/match/demo" className={`btn quiet demo-btn ${size}`}>
      Demo
      <span className="live-chip" aria-hidden="true">
        <span className="live-dot" />
        <span className="num">
          {m && <span className="chip-team">{m.batting.short} </span>}
          {m ? `${m.score.runs}/${m.score.wickets}` : "Live"}
        </span>
      </span>
      <span className="sr">
        {m ? `live match, ${m.batting.name} ${m.score.runs} for ${m.score.wickets}` : "live match"}
      </span>
    </Link>
  );
}

export function Navbar() {
  const path = usePath();
  const session = useSession();
  const [open, setOpen] = useState(false);
  useEffect(() => setOpen(false), [path]);
  useEffect(() => {
    if (!open) return;
    document.body.style.overflow = "hidden";
    const key = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    addEventListener("keydown", key);
    return () => {
      document.body.style.overflow = "";
      removeEventListener("keydown", key);
    };
  }, [open]);
  const solutions = SOLUTIONS.map((s) => (
    <Link key={s.slug} href={`/solutions/${s.slug}`}>
      <Icon name={s.icon} />
      {s.name}
    </Link>
  ));
  return (
    <header className={`nav ${open ? "open" : ""}`}>
      <div className="nav-row">
        <Wordmark />
        <nav className="nav-links" aria-label="Main">
          {LINKS.slice(0, 2).map(([href, name]) => (
            <Link key={href} href={href}>
              {name}
            </Link>
          ))}
          <Menu
            label="Solutions"
            align="left"
            className="nav-more"
            button={
              <>
                Solutions
                <Icon name="down" />
              </>
            }
          >
            {solutions}
          </Menu>
          {LINKS.slice(2).map(([href, name]) => (
            <Link key={href} href={href}>
              {name}
            </Link>
          ))}
        </nav>
        <div className="nav-end">
          <Demo />
          {session ? (
            <Account />
          ) : (
            <>
              <Link href="/login" className="btn plain">
                Log in
              </Link>
              <Link href="/signup" className="btn primary">
                Sign up
              </Link>
            </>
          )}
        </div>
        <button
          type="button"
          className="icon-btn nav-toggle"
          aria-expanded={open}
          aria-controls="nav-sheet"
          aria-label={open ? "Close the menu" : "Open the menu"}
          onClick={() => setOpen(!open)}
        >
          <Icon name={open ? "close" : "menu"} />
        </button>
      </div>
      {open && (
        <nav id="nav-sheet" className="nav-sheet" aria-label="Main">
          <ul className="nav-big">
            {[...LINKS, ["/about", "About"] as const].map(([href, name]) => (
              <li key={href}>
                <Link href={href} onClick={() => setOpen(false)}>
                  {name}
                </Link>
              </li>
            ))}
          </ul>
          <div className="nav-small">
            {solutions}
            <Link href="/changelog">
              <Icon name="clock" />
              Changelog
            </Link>
            <Link href="/support">
              <Icon name="ask" />
              Support
            </Link>
          </div>
          <div className="nav-foot">
            <Demo size="big" />
            {session ? (
              <>
                <Link href="/studio" className="btn primary big">
                  {session.user.studio ? "Open Studio" : "Score a match"}
                </Link>
                <Link href="/me" className="btn quiet big">
                  Your account
                </Link>
              </>
            ) : (
              <>
                <Link href="/login" className="btn quiet big">
                  Log in
                </Link>
                <Link href="/signup" className="btn primary big">
                  Sign up
                </Link>
              </>
            )}
          </div>
        </nav>
      )}
    </header>
  );
}
