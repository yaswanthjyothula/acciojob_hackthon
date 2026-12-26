import { useEffect, useState, type FormEvent } from "react";
import "../../styles/utility.css";
import { api, setSession, type Session } from "../../lib/api.ts";
import { formValues, toast, useSend, useSession } from "../../lib/hooks.ts";
import { go } from "../../lib/nav.tsx";
import { Link } from "../../ui/bits.tsx";
import { Icon } from "../../ui/icons.tsx";
import { CardLayout } from "../layout/CardLayout.tsx";

const links = (
  <p>
    <Link className="link" href="/login">
      Log in
    </Link>{" "}
    or{" "}
    <Link className="link" href="/signup">
      create an account
    </Link>
  </p>
);

/** With a link from us: choose a new password. */
function Choose({ token, again }: { token: string; again(): void }) {
  const { busy, error, send } = useSend();
  const [seen, setSeen] = useState(false);
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const { password } = formValues(e.currentTarget);
    void send(async () => {
      setSession(await api<Session>("POST", "/auth/reset", { token, password }));
      toast("Password changed. You're logged in.", "good");
      void go("/me");
    });
  };
  return (
    <CardLayout
      title="Choose a new password"
      about="Saving it logs you in here, and logs you out everywhere else."
      below={links}
    >
      <form className="stack" onSubmit={submit}>
        <label className="field">
          New password
          <span className="with-button">
            <input
              name="password"
              type={seen ? "text" : "password"}
              required
              minLength={6}
              maxLength={200}
              autoComplete="new-password"
              autoFocus
            />
            <button
              type="button"
              className="icon-btn"
              aria-pressed={seen}
              aria-label="Show password"
              onClick={() => setSeen(!seen)}
            >
              <Icon name="eye" />
            </button>
          </span>
          <small>
            At least 6 characters. Three words nobody would put together are easy to remember and hard to guess.
          </small>
        </label>
        {error && (
          <p className="error" role="alert">
            {error}{" "}
            <button type="button" className="link" onClick={again}>
              Ask for a new one
            </button>
          </p>
        )}
        <button className="btn primary big block" disabled={busy}>
          {busy ? "Saving" : "Save password"}
        </button>
      </form>
    </CardLayout>
  );
}

/** Without one: ask for it. */
function Ask() {
  const session = useSession();
  const { busy, error, send } = useSend();
  const [asked, setAsked] = useState("");
  if (asked)
    return (
      <CardLayout title="We've got your request" below={links}>
        <p>
          If {asked} has an account here, a person will write to it with a link. It works once, for an hour. Nobody will
          ever ask you for your password.
        </p>
        <button type="button" className="btn quiet big block" onClick={() => setAsked("")}>
          Use another email
        </button>
      </CardLayout>
    );
  return (
    <CardLayout
      title="Reset your password"
      about="Tell us the email you signed up with, and we'll send a link to choose a new one."
      below={links}
    >
      <form
        className="stack"
        onSubmit={async (e) => {
          e.preventDefault();
          const { email } = formValues(e.currentTarget);
          if (await send(() => api("POST", "/site/reset", { email }))) setAsked(email!);
        }}
      >
        <label className="field">
          Email
          <input
            name="email"
            type="email"
            required
            maxLength={120}
            autoComplete="email"
            defaultValue={session?.user.email}
          />
        </label>
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <button className="btn primary big block" disabled={busy}>
          {busy ? "Sending" : "Ask for a link"}
        </button>
      </form>
      <p className="hint">
        Do you log in with Google or GitHub? Then there's no password here to reset. Use the same button again.
      </p>
    </CardLayout>
  );
}

export default function ResetPassword() {
  const [token, setToken] = useState(() => location.hash.slice(1));
  useEffect(() => {
    if (location.hash) history.replaceState(null, "", location.pathname);
  }, []); // the link works once, but it still shouldn't stay in the history
  return token ? <Choose token={token} again={() => setToken("")} /> : <Ask />;
}
