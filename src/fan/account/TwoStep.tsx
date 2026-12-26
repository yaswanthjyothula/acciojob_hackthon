import { useState, type FormEvent } from "react";
import { api } from "../../lib/api.ts";
import { formValues, toast, useSend } from "../../lib/hooks.ts";
import { copy } from "../../lib/share.ts";
import { plural } from "../../ui/bits.tsx";
import { Qr } from "../../ui/Qr.tsx";
import { Sheet } from "../../ui/Sheet.tsx";
import type { Security } from "./Me.tsx";

type Step = { at: "scan"; secret: string; uri: string } | { at: "codes"; codes: string[] } | { at: "off" } | null;
const Code = () => (
  <label className="field">
    Six-digit code
    <input name="code" required inputMode="numeric" autoComplete="one-time-code" maxLength={12} placeholder="123456" />
  </label>
);

/** Turning two-step login on: scan a code, prove the app has it, keep the recovery codes. */
export function TwoStep({
  security,
  shared,
  reload,
}: {
  security: Security;
  shared: boolean;
  reload(): Promise<unknown>;
}) {
  const [step, setStep] = useState<Step>(null);
  const { busy, error, send } = useSend();
  const close = () => {
    setStep(null);
    void reload();
  };
  const start = () =>
    void send(async () =>
      setStep({ at: "scan", ...(await api<{ secret: string; uri: string }>("POST", "/me/two-factor")) }),
    );
  const on = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const v = formValues(e.currentTarget);
    void send(async () =>
      setStep({ at: "codes", ...(await api<{ codes: string[] }>("POST", "/me/two-factor/on", v)) }),
    );
  };
  const off = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const v = formValues(e.currentTarget);
    void send(async () => {
      await api("POST", "/me/two-factor/off", v);
      toast("Two-step login is off.");
      close();
    });
  };
  return (
    <section className="setting">
      <h2>Two-step login</h2>
      <p className="hint">
        {security.twoFactor
          ? `On. Logging in needs your password and a code from your phone. ${plural(security.codesLeft, "recovery code")} left.`
          : security.password
            ? "Ask for a code from your phone as well as your password. Anyone who scores matches should turn this on."
            : "This protects a password. Set one first, or turn on two-step login at Google or GitHub."}
      </p>
      {security.twoFactor ? (
        <button type="button" className="btn quiet" disabled={busy} onClick={() => setStep({ at: "off" })}>
          Turn off
        </button>
      ) : (
        <button type="button" className="btn quiet" disabled={busy || shared || !security.password} onClick={start}>
          Set up two-step login
        </button>
      )}
      {error && !step && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <Sheet
        open={!!step}
        title={
          step?.at === "codes"
            ? "Save your recovery codes"
            : step?.at === "off"
              ? "Turn off two-step login"
              : "Set up two-step login"
        }
        onClose={close}
      >
        {step?.at === "scan" && (
          <form className="stack" onSubmit={on}>
            <p>
              Scan this with an authenticator app, such as Google Authenticator or 1Password. The code is drawn on your
              own device.
            </p>
            <Qr text={step.uri} />
            <details className="fold">
              <summary>Can't scan it?</summary>
              <p className="hint">Add an account by hand and type this key.</p>
              <div className="copy-line">
                <code>{step.secret.match(/.{1,4}/g)!.join(" ")}</code>
              </div>
            </details>
            <Code />
            {error && (
              <p className="error" role="alert">
                {error}
              </p>
            )}
            <button className="btn primary big" disabled={busy}>
              Turn on
            </button>
          </form>
        )}
        {step?.at === "codes" && (
          <div className="stack">
            <p>
              Two-step login is on. If you lose your phone, each of these codes gets you in once. You won't see them
              again.
            </p>
            <ul className="recovery num">
              {step.codes.map((c) => (
                <li key={c}>{c}</li>
              ))}
            </ul>
            <div className="sheet-foot">
              <button
                type="button"
                className="btn quiet"
                onClick={() => void copy(step.codes.join("\n"), "Codes copied.")}
              >
                Copy the codes
              </button>
              <button type="button" className="btn primary" onClick={close}>
                I've saved them
              </button>
            </div>
          </div>
        )}
        {step?.at === "off" && (
          <form className="stack" onSubmit={off}>
            <p>Enter a code from your app to confirm that it's you.</p>
            <Code />
            {error && (
              <p className="error" role="alert">
                {error}
              </p>
            )}
            <button className="btn danger" disabled={busy}>
              Turn off
            </button>
          </form>
        )}
      </Sheet>
    </section>
  );
}
