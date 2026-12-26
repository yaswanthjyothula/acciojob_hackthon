import { useEffect, useRef, useState, type FormEvent } from "react";
import { api, setSession } from "../lib/api.ts";
import { createStore, toast, useSession, useStore } from "../lib/hooks.ts";

const dialog = createStore<{ reason: string; done(ok: boolean): void } | null>(null);

/** Asks the fan to sign in, and tells the caller whether they did, so their action can carry on. */
export function signIn(reason = "Join the match."): Promise<boolean> {
  return new Promise((done) => dialog.set({ reason, done }));
}

export function AuthDialog() {
  const ask = useStore(dialog);
  const ref = useRef<HTMLDialogElement>(null);
  const [mode, setMode] = useState<"signup" | "login">("signup");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (ask) { setError(""); ref.current?.showModal(); } else ref.current?.close(); }, [ask]);
  const finish = (ok: boolean) => { ask?.done(ok); dialog.set(null); };

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.currentTarget));
    setBusy(true); setError("");
    try {
      const s = await api("POST", `/auth/${mode}`, f);
      setSession(s);
      toast(mode === "signup" ? `Welcome, ${s.user.name}. You're in.` : `Welcome back, ${s.user.name}.`, "good");
      finish(true);
    } catch (err: any) { setError(err.message); } finally { setBusy(false); }
  }

  return (
    <dialog ref={ref} className="auth" aria-labelledby="auth-title" onCancel={() => finish(false)} onClick={(e) => { if (e.target === ref.current) finish(false); }}>
      <form onSubmit={submit}>
        <h2 id="auth-title">{mode === "signup" ? "Create your account" : "Log in"}</h2>
        <p>{ask?.reason}</p>
        {mode === "signup" && <label>Name<input name="name" required maxLength={40} autoComplete="name" /></label>}
        <label>Email<input name="email" type="email" required autoComplete="email" /></label>
        <label>Password<input name="password" type="password" required minLength={mode === "signup" ? 6 : 1} autoComplete={mode === "signup" ? "new-password" : "current-password"} aria-describedby={mode === "signup" ? "pw-hint" : undefined} /></label>
        {mode === "signup" && <small id="pw-hint">At least 6 characters.</small>}
        {error && <p className="error" role="alert">{error}</p>}
        <button className="btn primary" disabled={busy}>{busy ? "One moment" : mode === "signup" ? "Create account" : "Log in"}</button>
        <button type="button" className="btn text" onClick={() => { setMode(mode === "signup" ? "login" : "signup"); setError(""); }}>
          {mode === "signup" ? "I already have an account" : "I'm new here"}
        </button>
        <button type="button" className="close" aria-label="Close" onClick={() => finish(false)}>×</button>
      </form>
    </dialog>
  );
}

export function Account() {
  const s = useSession();
  if (!s) return <button className="btn quiet" onClick={() => void signIn()}>Log in</button>;
  return (
    <span className="account"><span className="who" title={s.user.role === "admin" ? "Admin" : undefined}>{s.user.name}</span>
      <button className="btn quiet" onClick={() => { setSession(null); toast("You've logged out."); }}>Log out</button></span>
  );
}
