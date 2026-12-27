import { useState } from "react";
import { oversText } from "../../shared/cricket.ts";
import { TEST_LOGINS } from "../../shared/test-logins.ts";
import { api, setSession, type ApiError, type Session } from "../lib/api.ts";
import { useBoard } from "../lib/board.ts";
import { toast, useSession } from "../lib/hooks.ts";
import { go } from "../lib/nav.tsx";
import { Crest } from "./bits.tsx";

export type Side = keyof typeof TEST_LOGINS;
const SIDES = {
  fan: {
    name: "Fan",
    side: "the user side",
    about: "Follow the live match, call the next over, chat, and ask the match anything.",
    open: "Log in as a fan",
    quick: "Use the fan demo login",
    at: "/match/demo",
  },
  admin: {
    name: "Studio",
    side: "the admin side",
    about: "Score a match ball by ball, and run the teams, the chat and the people.",
    open: "Log in to Studio",
    quick: "Use the Studio demo login",
    at: "/studio",
  },
} as const;

/** Logs in with a public test login, through the same call as everybody else. */
async function demoLogin(side: Side) {
  try {
    setSession(await api<Session>("POST", "/auth/login", TEST_LOGINS[side]));
    toast(`You're on the shared ${SIDES[side].name} demo login.`, "good");
    return true;
  } catch (err) {
    toast((err as ApiError).message, "bad");
    return false;
  }
}
/** Logs in and opens the side of the product that login belongs to. */
export async function enterDemo(side: Side) {
  if (await demoLogin(side)) await go(SIDES[side].at);
}

/** One line for places that already have a form of their own: the log in dialog, and Studio's front door. */
export function DemoLine({ side, onDone }: { side: Side; onDone?(): void }) {
  const [busy, setBusy] = useState(false);
  return (
    <p className="demo-line">
      Just looking?{" "}
      <button
        type="button"
        className="link"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          if (await demoLogin(side)) onDone?.();
          setBusy(false);
        }}
      >
        {busy ? "One moment" : SIDES[side].quick}
      </button>
    </p>
  );
}

/** A glimpse of what is behind each login: the score right now, and the keys a scorer presses. */
function Peek({ side }: { side: Side }) {
  const m = useBoard()?.[0];
  if (side === "admin")
    return (
      <div className="demo-peek is-keys" aria-hidden="true">
        {["0", "1", "2", "4", "6", "W"].map((k) => (
          <kbd key={k} className={k === "W" ? "is-out" : k === "4" || k === "6" ? "is-big" : ""}>
            {k}
          </kbd>
        ))}
      </div>
    );
  return (
    <div className="demo-peek" aria-hidden="true">
      {m && (
        <>
          <Crest team={m.batting} size="small" />
          <b className="num">
            {m.score.runs}/{m.score.wickets}
          </b>
          <span className="num">{oversText(m.score.legalBalls)} overs</span>
        </>
      )}
      <span className="live-dot" />
    </div>
  );
}

/** Both sides of the product, one tap away. Nothing to fill in. */
export function DemoLogins() {
  const [busy, setBusy] = useState<Side | null>(null);
  const now = useSession()?.user;
  const sides = Object.keys(SIDES) as Side[];
  return (
    <aside className="demo-logins" id="demo-logins" aria-labelledby="demo-title" tabIndex={-1}>
      <div>
        <h2 id="demo-title">Demo logins</h2>
        <p>One tap, nothing to fill in. Open both to see the match from each side.</p>
      </div>
      <ul>
        {sides.map((id) => {
          const d = SIDES[id];
          const here = now?.email === TEST_LOGINS[id].email;
          return (
            <li key={id}>
              <div>
                <h3>
                  {d.name} <small>{d.side}</small>
                </h3>
                <Peek side={id} />
              </div>
              <p>{d.about}</p>
              <button
                type="button"
                className="btn primary"
                disabled={!!busy}
                onClick={async () => {
                  setBusy(id);
                  await enterDemo(id);
                  setBusy(null);
                }}
              >
                {busy === id ? "One moment" : here ? `Carry on in ${d.name}` : d.open}
              </button>
              <p className="demo-type">
                <span className="sr">Email </span>
                <span>{TEST_LOGINS[id].email}</span>
                <span className="sr">, password </span>
                <span>{TEST_LOGINS[id].password}</span>
              </p>
            </li>
          );
        })}
      </ul>
      <p className="demo-note">
        {now && !now.shared
          ? `This logs you out of ${now.name}'s account.`
          : "Everyone shares these two, so other people can see what you do with them."}
      </p>
    </aside>
  );
}
