import { useState, type FormEvent } from "react";
import "../../styles/account.css";
import type { User } from "../../../shared/types.ts";
import { api, setSession, type Session } from "../../lib/api.ts";
import { formValues, toast, useLoad, useSend, useSession } from "../../lib/hooks.ts";
import { go } from "../../lib/nav.tsx";
import { signIn } from "../../ui/Auth.tsx";
import { agoText, Bones, Link, plural } from "../../ui/bits.tsx";
import { Sheet } from "../../ui/Sheet.tsx";
import { TwoStep } from "./TwoStep.tsx";

interface Call {
  id: number;
  matchId: string;
  title: string;
  team: string | null;
  innings: number;
  over: number;
  bucket: string;
  status: "open" | "scored" | "void";
  actualRuns: number | null;
  points: number;
  at: string;
}
export interface Security {
  twoFactor: boolean;
  password: boolean;
  linked: string[];
  codesLeft: number;
}
interface Mine {
  user: User;
  stats: { predictions: number; points: number; exact: number; matches: number };
  predictions: Call[];
  security: Security;
}

const RESULT = (c: Call) =>
  c.status === "open"
    ? "Waiting for the over"
    : c.status === "void"
      ? "The over wasn't bowled"
      : `It went for ${c.actualRuns}`;

function Calls({ calls }: { calls: Call[] }) {
  const [all, setAll] = useState(false);
  if (!calls.length)
    return (
      <p className="empty">
        You haven't called an over yet. Pick how many runs the next one goes for and it shows up here.{" "}
        <Link className="link" href="/match/demo">
          Open the live match
        </Link>
      </p>
    );
  return (
    <>
      <ul className="calls-made">
        {calls.slice(0, all ? 60 : 12).map((c) => (
          <li key={c.id}>
            <span className={`call-points num ${c.points === 10 ? "is-exact" : c.points ? "is-near" : ""}`}>
              {c.status === "scored" ? c.points : "–"}
            </span>
            <p>
              <strong>{c.team ? `${c.team}, over ${c.over}` : `Over ${c.over}`}</strong>
              <small>
                <Link href={`/match/${c.matchId}`}>{c.title}</Link>, {agoText(c.at)}
              </small>
            </p>
            <p className="call-said">
              <strong className="num">{c.bucket}</strong>
              <small>{RESULT(c)}</small>
            </p>
          </li>
        ))}
      </ul>
      {calls.length > 12 && !all && (
        <button type="button" className="btn quiet" onClick={() => setAll(true)}>
          Show all {calls.length}
        </button>
      )}
    </>
  );
}

/** One setting: a form that saves a fresh login, because changing a name or password makes the old one out of date. */
function Setting({
  title,
  about,
  button,
  children,
  run,
  disabled,
}: {
  title: string;
  about?: string;
  button: string;
  children: React.ReactNode;
  run(v: Record<string, string>): Promise<unknown>;
  disabled?: boolean;
}) {
  const { busy, error, send } = useSend();
  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = e.currentTarget;
    if (await send(() => run(formValues(form)))) form.reset();
  };
  return (
    <form className="setting" onSubmit={submit}>
      <h2>{title}</h2>
      {about && <p className="hint">{about}</p>}
      <fieldset className="stack" disabled={disabled || busy}>
        {children}
        <button className="btn quiet">{busy ? "One moment" : button}</button>
      </fieldset>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </form>
  );
}

function Remove({ user, password }: { user: User; password: boolean }) {
  const [open, setOpen] = useState(false);
  const { busy, error, send } = useSend();
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const v = formValues(e.currentTarget);
    void send(async () => {
      await api("DELETE", "/me", v);
      setSession(null);
      toast("Your account and everything in it is gone.");
      void go("/");
    });
  };
  return (
    <section className="setting">
      <h2>Delete your account</h2>
      <p className="hint">Your calls, points, messages, teams and matches go with it. This can't be undone.</p>
      <button
        type="button"
        className="btn danger"
        disabled={user.shared || user.role === "owner"}
        onClick={() => setOpen(true)}
      >
        Delete account
      </button>
      {user.role === "owner" && <p className="hint">You own this site, so make someone else the owner first.</p>}
      <Sheet open={open} title="Delete your account?" onClose={() => setOpen(false)}>
        <form className="stack" onSubmit={submit}>
          <p>
            This removes your account, your calls and points, every message you've sent, and the teams and matches you
            made. A match that has started and is on the public Matches page stays, without your name.
          </p>
          <label className="field">
            {password ? "Your password" : "Type your email address to confirm"}
            <input
              name="password"
              type={password ? "password" : "email"}
              required
              autoComplete={password ? "current-password" : "off"}
            />
          </label>
          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
          <div className="sheet-foot">
            <button type="button" className="btn quiet" onClick={() => setOpen(false)}>
              Keep my account
            </button>
            <button className="btn danger" disabled={busy}>
              Delete for good
            </button>
          </div>
        </form>
      </Sheet>
    </section>
  );
}

export default function Me() {
  const session = useSession();
  const { data, error, reload } = useLoad<Mine>(session ? "/me" : null);
  if (!session)
    return (
      <main id="content" className="message" tabIndex={-1}>
        <h1>Your account</h1>
        <p>Log in to see your points, the overs you've called and your settings.</p>
        <button
          type="button"
          className="btn primary big"
          onClick={() => void signIn("Log in to see your points and settings.")}
        >
          Log in
        </button>
      </main>
    );
  if (!data)
    return (
      <main id="content" className="band" tabIndex={-1}>
        {error ? <p className="empty">{error.message}</p> : <Bones n={7} />}
      </main>
    );
  const { user, stats, security } = data;
  const fresh = (s: Session) => {
    setSession(s);
    void reload();
  };
  return (
    <main id="content" className="me" tabIndex={-1}>
      <header className="me-top">
        <div className="band">
          <h1>{user.name}</h1>
          <dl>
            <div className="me-points">
              <dt>{stats.points === 1 ? "point" : "points"}</dt>
              <dd className="num">{stats.points.toLocaleString("en-IN")}</dd>
            </div>
            <div>
              <dt>{stats.predictions === 1 ? "call settled" : "calls settled"}</dt>
              <dd className="num">{stats.predictions}</dd>
            </div>
            <div>
              <dt>exactly right</dt>
              <dd className="num">{stats.exact}</dd>
            </div>
            <div>
              <dt>{stats.matches === 1 ? "match" : "matches"}</dt>
              <dd className="num">{stats.matches}</dd>
            </div>
          </dl>
        </div>
      </header>
      <div className="band me-grid">
        <section className="stack">
          <h2>Your calls</h2>
          <Calls calls={data.predictions} />
        </section>
        <div className="settings">
          {user.shared && (
            <p className="note">
              This is a shared test login, so its name, password and login steps stay as they are.{" "}
              <Link className="link" href="/signup">
                Sign up
              </Link>{" "}
              to try them on your own account.
            </p>
          )}
          <Setting
            title="Your name"
            about="Fans see this next to your messages and points."
            button="Save name"
            disabled={user.shared}
            run={async (v) => {
              fresh(await api("PATCH", "/me", v));
              toast("Name saved.", "good");
            }}
          >
            <label className="field">
              Name
              <input name="name" key={user.name} defaultValue={user.name} required maxLength={40} autoComplete="name" />
            </label>
          </Setting>
          <Setting
            title={security.password ? "Password" : "Set a password"}
            about={
              security.password
                ? "Changing it logs you out everywhere else."
                : "You log in with Google or GitHub. A password gives you a second way in."
            }
            button={security.password ? "Change password" : "Set password"}
            disabled={user.shared}
            run={async (v) => {
              fresh(await api("POST", "/me/password", v));
              toast("Password saved. Your other devices are logged out.", "good");
            }}
          >
            <label className="field">
              {security.password ? "Current password" : "Type your email address to confirm"}
              <input
                name="current"
                type={security.password ? "password" : "email"}
                required
                autoComplete={security.password ? "current-password" : "off"}
              />
            </label>
            <label className="field">
              New password
              <input name="password" type="password" required minLength={6} autoComplete="new-password" />
              <small>At least 6 characters.</small>
            </label>
          </Setting>
          <TwoStep security={security} shared={!!user.shared} reload={reload} />
          <section className="setting">
            <h2>Emails and other apps</h2>
            <ul className="rows">
              <li>
                <span>Which emails you get</span>
                <Link className="btn quiet small" href="/unsubscribe">
                  Choose
                </Link>
              </li>
              {user.studio && (
                <li>
                  <span>API keys and webhooks</span>
                  <Link className="btn quiet small" href="/studio/connections">
                    Open Studio
                  </Link>
                </li>
              )}
              {security.linked.length > 0 && (
                <li>
                  <span>Log in with</span>
                  <strong>{security.linked.map((l) => (l === "github" ? "GitHub" : "Google")).join(" and ")}</strong>
                </li>
              )}
            </ul>
          </section>
          <Remove user={user} password={security.password} />
        </div>
      </div>
    </main>
  );
}
