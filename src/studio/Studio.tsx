import { lazy, Suspense, useState, type ReactNode } from "react";
import "../styles/pad.css";
import "../styles/studio.css";
import { useSession, useTitle } from "../lib/hooks.ts";
import { Link } from "../lib/nav.tsx";
import type { Role } from "../../shared/types.ts";
import { Account, AuthForm } from "../ui/Auth.tsx";
import { DemoLine } from "../ui/DemoLogins.tsx";
import { Ball3, Bones } from "../ui/bits.tsx";
import { Icon, type IconName } from "../ui/icons.tsx";
import { Sheet } from "../ui/Sheet.tsx";
import { Activity, Overview } from "./pages/Overview.tsx";
import { Matches } from "./pages/Matches.tsx";
import { startPractice } from "./practice.ts";

const Desk = lazy(() => import("./desk/Desk.tsx"));
const Teams = lazy(() => import("./pages/Teams.tsx"));
const People = lazy(() => import("./pages/People.tsx"));
const Chat = lazy(() => import("./pages/Chat.tsx"));
const Data = lazy(() => import("./pages/Data.tsx"));
const Health = lazy(() => import("./pages/Health.tsx"));
const Inbox = lazy(() => import("./pages/Inbox.tsx"));
const Connections = lazy(() => import("./pages/Connections.tsx"));

interface Section {
  path: string;
  name: string;
  icon: IconName;
  /** Who may open it. Anyone with an account sees their own matches and teams there. */
  for: "anyone" | "admin";
  page(rest: string[]): ReactNode;
}

/** Every page of Studio, in menu order. The server checks the same roles again on each request. */
const SECTIONS: Section[] = [
  { path: "", name: "Overview", icon: "home", for: "anyone", page: () => <Overview /> },
  {
    path: "matches",
    name: "Matches",
    icon: "card",
    for: "anyone",
    page: ([what]) => <Matches making={what === "new"} />,
  },
  { path: "teams", name: "Teams", icon: "shirt", for: "anyone", page: ([id]) => <Teams id={id} /> },
  { path: "chat", name: "Chat", icon: "chat", for: "admin", page: () => <Chat /> },
  { path: "people", name: "People", icon: "users", for: "admin", page: () => <People /> },
  { path: "inbox", name: "Inbox", icon: "inbox", for: "admin", page: () => <Inbox /> },
  { path: "connections", name: "Connections", icon: "hook", for: "anyone", page: () => <Connections /> },
  { path: "data", name: "Data", icon: "database", for: "admin", page: ([table]) => <Data table={table} /> },
  { path: "activity", name: "Activity", icon: "clock", for: "anyone", page: () => <Activity /> },
  { path: "health", name: "Health", icon: "pulse", for: "admin", page: () => <Health /> },
];

const may = (role: Role, s: Section) => s.for === "anyone" || role !== "fan";

export default function Studio({ path }: { path: string }) {
  const s = useSession();
  const [menu, setMenu] = useState(false);
  const [first = "", ...rest] = path
    .replace(/^\/studio\/?/, "")
    .split("/")
    .filter(Boolean);
  const desk = first === "match" && rest[0];
  const here = SECTIONS.find((x) => x.path === first);
  useTitle(`${desk ? "Scoring desk" : (here?.name ?? "Studio")} | Krikbuzz Studio`);
  if (!s) return <Door />;
  if (!s.user.studio && here?.path === "") return <Welcome name={s.user.name} />;
  const links = SECTIONS.filter((x) => may(s.user.role, x));
  const nav = (close?: () => void) => (
    <ul>
      {links.map((x) => (
        <li key={x.path}>
          <Link
            href={x.path ? `/studio/${x.path}` : "/studio"}
            aria-current={!desk && x.path === first ? "page" : undefined}
            title={desk ? x.name : undefined}
            onClick={close}
          >
            <Icon name={x.icon} />
            <span>{x.name}</span>
          </Link>
        </li>
      ))}
    </ul>
  );
  return (
    <div className={`studio ${desk ? "at-desk" : ""}`}>
      <a className="skip" href="#content">
        Skip to the page
      </a>
      <aside className="studio-side">
        <Link href="/studio" className="wordmark" aria-label="Krikbuzz Studio, overview">
          <Ball3 />
          <span>Studio</span>
        </Link>
        <nav aria-label="Studio">{nav()}</nav>
        <div className="side-foot">
          <Link href="/" className="to-site">
            <Icon name="out" />
            <span>Fan site</span>
          </Link>
        </div>
      </aside>
      <header className="studio-top">
        <button type="button" className="icon-btn" aria-label="Studio menu" onClick={() => setMenu(true)}>
          <Icon name="menu" />
        </button>
        <Link href="/studio" className="wordmark">
          <Ball3 />
          Studio
        </Link>
        <Account />
      </header>
      <div className="studio-account">
        <Account />
      </div>
      <main id="content" className="studio-main" tabIndex={-1}>
        <Suspense fallback={<Bones n={7} />}>
          {desk ? <Desk key={desk} id={desk} /> : here && may(s.user.role, here) ? here.page(rest) : <Lost />}
        </Suspense>
      </main>
      {menu && (
        <Sheet title="Studio" onClose={() => setMenu(false)}>
          <nav className="menu-sheet" aria-label="Studio">
            {nav(() => setMenu(false))}
            <Link href="/" className="to-site">
              <Icon name="out" />
              Fan site
            </Link>
          </nav>
        </Sheet>
      )}
    </div>
  );
}

const Lost = () => (
  <section className="empty-page">
    <h1>That page isn't here</h1>
    <p>It may need a different role, or the address may be wrong.</p>
    <Link className="btn primary" href="/studio">
      Back to the overview
    </Link>
  </section>
);

function Door() {
  const [mode, setMode] = useState<"login" | "signup">("login");
  return (
    <main className="door" id="content">
      <div>
        <Link href="/" className="wordmark">
          <Ball3 />
          Krikbuzz Studio
        </Link>
        <h1>Score the match. The crowd sees it now.</h1>
        <p className="lede">Log in to open your scoring desk, teams and matches.</p>
      </div>
      <div className="door-card">
        <h2>{mode === "login" ? "Log in" : "Create your account"}</h2>
        <DemoLine side="admin" />
        <AuthForm mode={mode} next="/studio" onMode={setMode} onDone={() => {}} />
      </div>
    </main>
  );
}

/** Somebody who hasn't scored anything yet. Two ways in: their own match, or one that is ready to go. */
function Welcome({ name }: { name: string }) {
  const [busy, setBusy] = useState(false);
  return (
    <main className="door one" id="content">
      <div>
        <Link href="/" className="wordmark">
          <Ball3 />
          Krikbuzz Studio
        </Link>
        <h1>Hello {name.split(" ")[0]}. Whose match is it?</h1>
        <p className="lede">
          Add your two teams, pick the overs and send one link to everyone. They see each ball as you score it, and the
          scorecard is kept for good. It's free.
        </p>
        <div className="row">
          <Link className="btn primary big" href="/studio/matches/new">
            Create a match
          </Link>
          <button
            type="button"
            className="btn quiet big"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              await startPractice();
              setBusy(false);
            }}
          >
            {busy ? "Setting up" : "Start a practice match"}
          </button>
        </div>
        <p className="hint">
          A practice match has two full teams, the toss done and the openers in, so you're scoring in a few seconds. It
          tidies itself away after two days.
        </p>
      </div>
    </main>
  );
}
