import { useEffect, useEffectEvent, useRef, useState, type FormEvent } from "react";
import { api, ApiError, setSession, type Session } from "../lib/api.ts";
import { toast, useLoad, useSession } from "../lib/hooks.ts";
import { go, Link, usePath } from "../lib/nav.tsx";
import { createStore, useStore } from "../lib/store.ts";
import { DemoLine, enterDemo } from "./DemoLogins.tsx";
import { GitHubLogo, GoogleLogo, Icon } from "./icons.tsx";
import { Menu } from "./Menu.tsx";
import { Sheet } from "./Sheet.tsx";

export type AuthMode = "signup" | "login";
const PROVIDERS = [
  ["google", "Google", GoogleLogo],
  ["github", "GitHub", GitHubLogo],
] as const;

/** Creating an account or logging in. The dialog and the /signup and /login pages all use this one form. */
export function AuthForm({
  mode,
  next = "/match/demo",
  onDone,
  onMode,
}: {
  mode: AuthMode;
  next?: string;
  onDone(s: Session): void;
  onMode?(m: AuthMode): void;
}) {
  const { data: ready } = useLoad<Record<"google" | "github", boolean>>("/auth/providers");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [seen, setSeen] = useState(false);
  const [code, setCode] = useState(false);
  const form = useRef<HTMLFormElement>(null);
  const signup = mode === "signup";
  useEffect(() => {
    setError("");
    setCode(false);
  }, [mode]);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const values = Object.fromEntries(new FormData(e.currentTarget));
    setBusy(true);
    setError("");
    try {
      const s = await api<Session>("POST", `/auth/${mode}`, values);
      setSession(s);
      toast(signup ? `Welcome, ${s.user.name}. You're in.` : `Welcome back, ${s.user.name}.`, "good");
      onDone(s);
    } catch (err) {
      const x = err as ApiError;
      if (x.code === "two_factor" && !code) {
        setCode(true);
        setTimeout(() => form.current?.querySelector<HTMLInputElement>("[name=code]")?.focus(), 30);
      } else setError(x.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form ref={form} className="auth-form" onSubmit={submit}>
      {signup && (
        <label className="field">
          Name
          <input name="name" required maxLength={40} autoComplete="name" />
          <small>Fans see this next to your messages and points.</small>
        </label>
      )}
      <label className="field">
        Email
        <input name="email" type="email" required autoComplete="email" inputMode="email" />
      </label>
      <label className="field">
        Password
        <span className="with-button">
          <input
            name="password"
            type={seen ? "text" : "password"}
            required
            minLength={signup ? 6 : 1}
            autoComplete={signup ? "new-password" : "current-password"}
            aria-describedby={signup ? "pw-hint" : undefined}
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
        {signup && <small id="pw-hint">At least 6 characters.</small>}
      </label>
      {!signup && (
        <Link className="link forgot" href="/reset-password">
          Forgot your password?
        </Link>
      )}
      {code && (
        <label className="field">
          Code from your authenticator app
          <input name="code" required inputMode="numeric" autoComplete="one-time-code" maxLength={12} />
          <small>Lost your phone? Use one of your recovery codes.</small>
        </label>
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <button className="btn primary big block" disabled={busy}>
        {busy ? "One moment" : signup ? "Create account" : "Log in"}
      </button>
      {signup && (
        <p className="field-hint">
          By creating an account you agree to the{" "}
          <Link className="link" href="/terms">
            Terms of Service
          </Link>{" "}
          and the{" "}
          <Link className="link" href="/privacy">
            Privacy Policy
          </Link>
          .
        </p>
      )}
      <p className="or">
        <span>or {signup ? "sign up" : "log in"} with</span>
      </p>
      <div className="providers">
        {PROVIDERS.map(([id, name, Logo]) =>
          ready?.[id] ? (
            <a key={id} className="btn quiet" href={`/api/auth/${id}?next=${encodeURIComponent(next)}`}>
              <Logo />
              <span className="sr">{signup ? "Sign up" : "Log in"} with </span>
              {name}
            </a>
          ) : (
            <button key={id} type="button" className="btn quiet" disabled aria-describedby="providers-note">
              <Logo />
              <span className="sr">{signup ? "Sign up" : "Log in"} with </span>
              {name}
            </button>
          ),
        )}
        {ready && !ready.google && !ready.github && (
          <p id="providers-note" className="field-hint">
            Google and GitHub aren't connected on this site yet. Use your email.
          </p>
        )}
      </div>
      {onMode && (
        <p className="auth-swap">
          {signup ? "Already have an account?" : "New here?"}{" "}
          <button type="button" className="link" onClick={() => onMode(signup ? "login" : "signup")}>
            {signup ? "Log in" : "Create an account"}
          </button>
        </p>
      )}
    </form>
  );
}

const dialog = createStore<{ reason: string; done(ok: boolean): void } | null>(null);
/** Asks the fan to sign in, and tells the caller whether they did, so what they were doing can carry on. */
export const signIn = (reason = "Join the match.") => new Promise<boolean>((done) => dialog.set({ reason, done }));

export function AuthDialog() {
  const ask = useStore(dialog);
  const [mode, setMode] = useState<AuthMode>("signup");
  const finish = (ok: boolean) => {
    ask?.done(ok);
    dialog.set(null);
  };
  const path = usePath();
  const dismiss = useEffectEvent(() => finish(false));
  useEffect(() => dismiss(), [path]); // a link in the dialog was followed
  return (
    <Sheet open={!!ask} title={mode === "signup" ? "Create your account" : "Log in"} onClose={() => finish(false)}>
      <p className="muted">{ask?.reason}</p>
      <DemoLine side="fan" onDone={() => finish(true)} />
      <AuthForm mode={mode} next={location.pathname} onMode={setMode} onDone={() => finish(true)} />
    </Sheet>
  );
}

export function logOut() {
  setSession(null);
  toast("You've logged out.");
  if (/^\/(me|studio)/.test(location.pathname)) void go("/");
}

/** Log in, or who you are and where you can go. */
export function Account({ quiet = "btn quiet small" }: { quiet?: string }) {
  const s = useSession();
  if (!s)
    return (
      <button className={quiet} onClick={() => void signIn("Predict overs, chat with fans and keep your points.")}>
        Log in
      </button>
    );
  return (
    <Menu
      label={`Your account, ${s.user.name}`}
      className="avatar"
      button={<span aria-hidden="true">{s.user.name.trim()[0]!.toUpperCase()}</span>}
    >
      <p className="menu-who">
        <strong>{s.user.name}</strong>
        <span>
          {s.user.role === "owner" ? "Owner" : s.user.role === "admin" ? "Admin" : s.user.studio ? "Scorer" : "Fan"}
        </span>
      </p>
      <Link href="/me">
        <Icon name="user" />
        Your account
      </Link>
      <Link href="/studio">
        <Icon name="card" />
        {s.user.studio ? "Open Studio" : "Score a match"}
      </Link>
      {s.user.shared && (
        <button type="button" onClick={() => void enterDemo(s.user.role === "fan" ? "admin" : "fan")}>
          <Icon name="swap" />
          {s.user.role === "fan" ? "Switch to the Studio demo" : "Switch to the fan demo"}
        </button>
      )}
      <button type="button" onClick={logOut}>
        <Icon name="out" />
        Log out
      </button>
    </Menu>
  );
}
