import { useEffect, useEffectEvent, useState, type FormEvent } from "react";
import "../../styles/utility.css";
import type { EmailChoices } from "../../../shared/site.ts";
import { api } from "../../lib/api.ts";
import { formValues, toast, useSend, useSession } from "../../lib/hooks.ts";
import { signIn } from "../../ui/Auth.tsx";
import { Bones } from "../../ui/bits.tsx";
import { CardLayout } from "../layout/CardLayout.tsx";

type Mine = EmailChoices & { email: string };
const KINDS = [
  ["product", "Product updates", "New things you can do here, about once a month."],
  ["changelog", "Changelog", "What's new, improved and fixed, with each version."],
] as const;

/** Which emails someone gets. Opened by a person who is logged in, from the link at the end of an email, or by anyone who wants them to stop. */
export default function Unsubscribe() {
  const session = useSession();
  const [token] = useState(() => location.hash.slice(1));
  const known = !!session || !!token;
  const [mine, setMine] = useState<Mine | null>(null);
  const [stopped, setStopped] = useState("");
  const { busy, error, send } = useSend();
  const read = useEffectEvent(() => {
    setMine(null);
    const signed = token ? { headers: { "x-email-token": token } } : {};
    if (known) void send(async () => setMine(await api<Mine>("GET", "/site/email-choices", undefined, signed)));
  });
  useEffect(() => read(), [session?.user.id, token]);

  const save = (to: EmailChoices) => api<Mine>("PUT", "/site/email-choices", { ...to, token });
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const on = new FormData(e.currentTarget);
    const to = { product: on.has("product"), changelog: on.has("changelog") };
    // Anyone can stop emails to an address, but only its owner can start them.
    if (!known && !(await signIn("Log in, so we know which address this is for."))) return;
    await send(async () => {
      setMine(await save(to));
      toast("Your choices are saved.", "good");
    });
  }
  const stopMine = () =>
    void send(async () => {
      const now = await save({ product: false, changelog: false });
      setMine(now);
      setStopped(now.email);
    });
  const stopAny = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const { email } = formValues(e.currentTarget);
    void send(async () => {
      await api("POST", "/site/unsubscribe", { email });
      setStopped(email!);
    });
  };

  if (stopped)
    return (
      <CardLayout
        title="You're unsubscribed"
        about={`${stopped} won't get product updates or changelog emails from us.`}
      >
        <p>We'll still write if you ask us something, or if something happens to your account.</p>
        <button type="button" className="btn quiet big block" onClick={() => setStopped("")}>
          I've changed my mind
        </button>
      </CardLayout>
    );
  return (
    <CardLayout
      title="Your emails"
      about={
        mine
          ? `What we may send to ${mine.email}.`
          : "Choose what we may send you. Both are off until you turn them on."
      }
      below={<p>We haven't started sending emails yet. What you choose here counts from the first one.</p>}
    >
      {known && !mine && !error ? (
        <Bones n={5} />
      ) : (
        <form key={mine ? `${mine.product}${mine.changelog}` : "new"} className="stack" onSubmit={submit}>
          {KINDS.map(([id, name, about]) => (
            <label key={id} className="check email-kind">
              <input type="checkbox" name={id} defaultChecked={mine?.[id]} />
              <span>
                <strong>{name}</strong>
                <small>{about}</small>
              </span>
            </label>
          ))}
          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
          <button className="btn primary big block" disabled={busy}>
            {busy ? "Saving" : "Save my choices"}
          </button>
        </form>
      )}
      {mine ? (
        <button type="button" className="btn quiet big block" disabled={busy} onClick={stopMine}>
          Unsubscribe from everything
        </button>
      ) : (
        !known && (
          <form className="stack stop-any" onSubmit={stopAny}>
            <h2>Just want them to stop?</h2>
            <label className="field">
              Email
              <span className="with-go">
                <input name="email" type="email" required maxLength={120} autoComplete="email" />
                <button className="btn quiet" disabled={busy}>
                  Unsubscribe
                </button>
              </span>
            </label>
          </form>
        )
      )}
    </CardLayout>
  );
}
