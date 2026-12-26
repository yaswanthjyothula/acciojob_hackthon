import { useState } from "react";
import { api } from "../../lib/api.ts";
import { formValues, useSend, useSession } from "../../lib/hooks.ts";
import { Icon } from "../../ui/icons.tsx";

interface Props {
  kind: "support" | "report";
  label: string;
  hint?: string;
  button: string;
  done: string;
}

/** Sends a message to the team's inbox in Studio. Used for help and for security reports. */
export function ContactForm({ kind, label, hint, button, done }: Props) {
  const session = useSession();
  const { busy, error, send } = useSend();
  const [sentTo, setSentTo] = useState("");
  if (sentTo)
    return (
      <div className="sent" role="status">
        <Icon name="check" />
        <h3>We've got it</h3>
        <p>
          {done} We'll write to {sentTo}.
        </p>
        <button type="button" className="btn quiet" onClick={() => setSentTo("")}>
          Send another
        </button>
      </div>
    );
  return (
    <form
      className="stack"
      onSubmit={async (e) => {
        e.preventDefault();
        const values = formValues(e.currentTarget);
        if (await send(() => api("POST", `/site/${kind}`, values))) setSentTo(values.email!);
      }}
    >
      <div className="two-fields">
        <label className="field">
          Your name
          <input
            name="name"
            autoComplete="name"
            maxLength={80}
            required={kind === "support"}
            defaultValue={session?.user.name}
          />
          {kind === "report" && <small>Optional</small>}
        </label>
        <label className="field">
          Email
          <input
            name="email"
            type="email"
            autoComplete="email"
            required
            maxLength={120}
            defaultValue={session?.user.email}
          />
        </label>
      </div>
      <label className="field">
        {label}
        <textarea name="message" rows={6} required minLength={10} maxLength={2000} />
        {hint && <small>{hint}</small>}
      </label>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <button className="btn primary big" disabled={busy}>
        {busy ? "Sending" : button}
      </button>
    </form>
  );
}
