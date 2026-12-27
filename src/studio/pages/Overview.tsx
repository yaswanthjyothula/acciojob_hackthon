import { useEffect, useState } from "react";
import type { Activity as Entry, Overview as Data, StudioMatch } from "../../../shared/studio.ts";
import { oversText } from "../../../shared/cricket.ts";
import { api } from "../../lib/api.ts";
import { useLoad, useSession } from "../../lib/hooks.ts";
import { Link } from "../../lib/nav.tsx";
import { agoText, Bones, Crest, dateText, plural, timeText, whenText } from "../../ui/bits.tsx";
import { Icon, type IconName } from "../../ui/icons.tsx";
import { startPractice } from "../practice.ts";

const greeting = (hour: number) => (hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening");

export const PageHead = ({ title, about, children }: { title: string; about?: string; children?: React.ReactNode }) => (
  <header className="page-head">
    <div>
      <h1>{title}</h1>
      {about && <p className="muted">{about}</p>}
    </div>
    {children && <div className="row">{children}</div>}
  </header>
);

export const Trouble = ({ message, again }: { message: string; again(): void }) => (
  <div className="empty-page">
    <p className="error" role="alert">
      {message}
    </p>
    <button type="button" className="btn quiet" onClick={again}>
      Try again
    </button>
  </div>
);

const STATE = {
  scheduled: ["Not started", ""],
  live: ["Live", "live"],
  innings_over: ["Innings break", "warn"],
  match_over: ["Next match soon", ""],
  finished: ["Finished", ""],
} as const;
export const State = ({ m }: { m: StudioMatch }) => {
  const [text, tone] = STATE[m.phase];
  return (
    <span className={`badge ${tone === "warn" ? "warn" : ""}`}>
      {tone === "live" && <span className="live-dot" />}
      {text}
    </span>
  );
};

const scoreOf = (m: StudioMatch) => (m.phase === "scheduled" ? null : `${m.runs}/${m.wickets}`);

/** One match as a row: who, where it stands, and the one thing to do next. */
export function MatchRow({ m, actions, foot }: { m: StudioMatch; actions?: React.ReactNode; foot?: React.ReactNode }) {
  const next = !m.can.score ? "Watch" : m.phase === "scheduled" ? "Set up" : m.phase === "finished" ? "Open" : "Score";
  return (
    <li className="match-row">
      <span className="crests">
        {m.home && <Crest team={m.home} />}
        {m.away && <Crest team={m.away} />}
      </span>
      <div className="match-who">
        <strong>{m.title}</strong>
        <span className="hint">
          {m.home?.name} v {m.away?.name}
          {m.venue ? `, ${m.venue}` : ""}
          {m.practice
            ? ". Practice"
            : m.listing === "link"
              ? ". Only with the link"
              : m.listing === "asked"
                ? foot
                  ? `. Made by ${m.createdBy ?? "a deleted account"}`
                  : ". Waiting for a place on the Matches page"
                : ""}
        </span>
      </div>
      <div className="match-now">
        {scoreOf(m) ? (
          <>
            <b className="num">
              {m.batting} {scoreOf(m)}
            </b>
            <span className="hint num">
              {m.result ?? `${oversText(m.legalBalls)} of ${m.overs} overs${m.target ? `, target ${m.target}` : ""}`}
            </span>
          </>
        ) : (
          <span className="hint">{m.startsAt ? whenText(m.startsAt) : `${m.overs} overs a side`}</span>
        )}
      </div>
      <State m={m} />
      <span className="hint num watching" title="Watching now">
        <Icon name="eye" />
        {m.watching}
        <span className="sr"> watching</span>
      </span>
      <span className="row-end">
        {m.mode === "auto" ? (
          <Link className="btn quiet small" href={`/match/${m.id}`}>
            Watch
          </Link>
        ) : (
          !m.archived && (
            <Link
              className={`btn small ${m.can.score && m.phase !== "finished" ? "primary" : "quiet"}`}
              href={m.can.score ? `/studio/match/${m.id}` : `/match/${m.id}`}
            >
              {next}
            </Link>
          )
        )}
        {actions}
      </span>
      {foot && <div className="row match-ask">{foot}</div>}
    </li>
  );
}

export function Overview() {
  const s = useSession()!;
  const { data, error, reload } = useLoad<Data>("/studio/overview", 5000);
  const [busy, setBusy] = useState(false);
  if (error && !data) return <Trouble message={error.message} again={reload} />;
  const t = data?.today;
  const facts: [string, number | undefined, IconName][] = [
    ["watching now", data?.watching, "eye"],
    ["balls today", t?.balls, "live"],
    ["scored by hand", t?.scored, "pencil"],
    ["predictions", t?.predictions, "predict"],
    ["chat messages", t?.messages, "chat"],
    ["messages blocked", t?.blocked, "shield"],
    ["questions asked", t?.questions, "ask"],
    ["new accounts", t?.accounts, "user"],
  ];
  return (
    <>
      <PageHead title={`${greeting(new Date().getHours())}, ${s.user.name.split(" ")[0]}`}>
        <button
          type="button"
          className="btn quiet"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            await startPractice();
            setBusy(false);
          }}
        >
          <Icon name="play" />
          Practice match
        </button>
        <Link className="btn primary" href="/studio/matches/new">
          <Icon name="plus" />
          New match
        </Link>
      </PageHead>
      <section aria-labelledby="on-now">
        <h2 id="on-now">On now</h2>
        {!data ? (
          <Bones n={4} />
        ) : data.matches.length ? (
          <ul className="match-list">
            {data.matches.map((m) => (
              <MatchRow key={m.id} m={m} />
            ))}
          </ul>
        ) : (
          <p className="empty">Nothing is on. Create a match, or start a practice match to try the desk.</p>
        )}
      </section>
      {s.user.role !== "fan" && (
        <section aria-labelledby="today">
          <h2 id="today">The last 24 hours</h2>
          <dl className="facts">
            {facts.map(([label, n, icon]) => (
              <div key={label}>
                <dt>
                  <Icon name={icon} />
                  {label}
                </dt>
                <dd className="num">{n === undefined ? "–" : n.toLocaleString("en-IN")}</dd>
              </div>
            ))}
          </dl>
        </section>
      )}
      <section aria-labelledby="lately">
        <h2 id="lately">Latest changes</h2>
        {data &&
          (data.activity.length ? (
            <>
              <Entries list={data.activity} />
              <Link className="link" href="/studio/activity">
                See all activity
              </Link>
            </>
          ) : (
            <p className="empty">Changes that you and your scorers make will be listed here.</p>
          ))}
      </section>
    </>
  );
}

const ICON: Record<string, IconName> = {
  create: "plus",
  edit: "pencil",
  archive: "archive",
  restore: "archive",
  delete: "trash",
  lineup: "users",
  scorer: "user",
  team: "shirt",
  listing: "live",
  role: "shield",
  mute: "chat",
  chat: "chat",
  reset: "key",
  undo: "undo",
  toss: "swap",
  start: "play",
  close: "check",
  reopen: "undo",
  abandon: "warn",
  revise: "clock",
  batter: "swap",
  swap: "swap",
  bowler: "swap",
  key: "key",
  hook: "hook",
  inbox: "inbox",
};

/** What was done, with the match as a link: in the sentence when it is named there, and after it otherwise. */
function Said({ a }: { a: Entry }) {
  const text =
    a.action === "toss" ? `recorded the toss: ${a.detail}` : a.detail.charAt(0).toLowerCase() + a.detail.slice(1);
  if (!a.match || !a.matchId) return <>{text}</>;
  const at = text.indexOf(a.match);
  return (
    <>
      {at < 0 ? `${text} ` : text.slice(0, at)}
      <Link className="link" href={`/studio/match/${a.matchId}`}>
        {a.match}
      </Link>
      {at < 0 ? "" : text.slice(at + a.match.length)}
    </>
  );
}

const Entries = ({ list }: { list: Entry[] }) => (
  <ul className="entries">
    {list.map((a) => (
      <li key={a.id}>
        <Icon name={ICON[a.action] ?? "clock"} />
        <p>
          <strong>{a.who}</strong> <Said a={a} />
        </p>
        <time dateTime={a.at} title={`${dateText(a.at, true)}, ${timeText(a.at)}`}>
          {agoText(a.at)}
        </time>
      </li>
    ))}
  </ul>
);

/** Who changed what, and when. Nothing in Studio can edit this list. */
export function Activity() {
  const [list, setList] = useState<Entry[] | null>(null);
  const [more, setMore] = useState(true);
  const [problem, setProblem] = useState("");
  const load = async (before?: number) => {
    try {
      const r = await api<{ activity: Entry[] }>("GET", `/studio/activity${before ? `?before=${before}` : ""}`);
      setList((l) => [...(before ? (l ?? []) : []), ...r.activity]);
      setMore(r.activity.length === 50);
      setProblem("");
    } catch (err) {
      setProblem((err as Error).message);
    }
  };
  useEffect(() => void load(), []);
  return (
    <>
      <PageHead title="Activity" about="Every change made in Studio, with who made it. Kept for 90 days." />
      {problem ? (
        <Trouble message={problem} again={() => void load()} />
      ) : !list ? (
        <Bones n={8} />
      ) : list.length ? (
        <>
          <Entries list={list} />
          {more ? (
            <button type="button" className="btn quiet" onClick={() => void load(list.at(-1)!.id)}>
              Show earlier
            </button>
          ) : (
            <p className="hint">That's everything, {plural(list.length, "change")}.</p>
          )}
        </>
      ) : (
        <p className="empty">Nothing yet. Create a match and it will show up here.</p>
      )}
    </>
  );
}
