import { useMemo, useState, type FormEvent } from "react";
import "../../styles/utility.css";
import { calendarFile } from "../../../shared/ical.ts";
import { DEMO_SIZES, DEMO_USES, demoSlots } from "../../../shared/site.ts";
import { api, saveFile, type ApiError } from "../../lib/api.ts";
import { formValues, useLoad, useSend, useSession } from "../../lib/hooks.ts";
import { Bones, Link, timeText } from "../../ui/bits.tsx";
import { Icon } from "../../ui/icons.tsx";
import { longDay, SlotPicker } from "../parts/SlotPicker.tsx";

const PLAN = [
  ["First 5 minutes", "You tell us how you run your matches, and we add your two teams."],
  [
    "Next 15",
    "You score an over yourself, make a mistake on purpose and take it back. We watch it arrive on a fan's phone.",
  ],
  ["Last 10", "Your questions: scorers, screens at the ground, your own app, and what it doesn't do yet."],
] as const;

function Booked({ slot, email }: { slot: string; email: string }) {
  const entry = {
    id: `demo-${slot}@${location.host}`,
    title: "Krikbuzz Live demo",
    start: slot,
    minutes: 30,
    made: Date.now(),
    about:
      "Half an hour on the scoring desk, with your own teams. Have the names of eleven players a side ready if you can.",
  };
  const add = () => saveFile("krikbuzz-demo.ics", new Blob([calendarFile([entry])], { type: "text/calendar" }));
  return (
    <section className="card demo-booked" role="status">
      <Icon name="check" />
      <h2>
        See you on {longDay(slot)} at {timeText(slot)}
      </h2>
      <p>
        We'll write to {email} with a link to the video call before then. If the time stops working for you, answer that
        email.
      </p>
      <div className="row">
        <button type="button" className="btn primary big" onClick={add}>
          Add to my calendar
        </button>
        <Link className="btn quiet big" href="/studio">
          Try the desk now
        </Link>
      </div>
    </section>
  );
}

export default function BookDemo() {
  const session = useSession();
  const { data, error: late, reload } = useLoad<{ taken: string[] }>("/site/demo-times");
  const { busy, error, send } = useSend();
  const [slot, setSlot] = useState("");
  const [booked, setBooked] = useState<{ slot: string; email: string } | null>(null);
  const free = useMemo(() => (data ? demoSlots().filter((at) => !data.taken.includes(at)) : null), [data]);

  async function book(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const values = formValues(e.currentTarget);
    const ok = await send(() =>
      api("POST", "/site/demo", { ...values, slot }).catch((err: ApiError) => {
        if (err.status === 409) {
          setSlot("");
          void reload();
        }
        throw err;
      }),
    );
    if (ok) {
      setBooked({ slot, email: values.email! });
      scrollTo({ top: 0 });
    }
  }

  return (
    <main id="content" className="demo" tabIndex={-1}>
      <div className="band demo-page">
        <header className="page-head">
          <h1>See it score your match</h1>
          <p className="lede">
            Half an hour on a video call, with your own teams on the desk and you pressing the buttons.
          </p>
        </header>
        {booked ? (
          <Booked {...booked} />
        ) : (
          <form className="card demo-form" onSubmit={book}>
            <div className="stack">
              <h2>About you</h2>
              <label className="field">
                Your name
                <input name="name" required maxLength={80} autoComplete="name" defaultValue={session?.user.name} />
              </label>
              <label className="field">
                Work email
                <input
                  name="email"
                  type="email"
                  required
                  maxLength={120}
                  autoComplete="email"
                  defaultValue={session?.user.email}
                />
                <small>A personal one is fine if you score for a club.</small>
              </label>
              <label className="field">
                Company or club size
                <select name="size" required defaultValue="">
                  <option value="" disabled>
                    Choose a size
                  </option>
                  {DEMO_SIZES.map((s) => (
                    <option key={s}>{s}</option>
                  ))}
                </select>
              </label>
              <label className="field">
                What would you use it for?
                <select name="use" required defaultValue="">
                  <option value="" disabled>
                    Choose the closest
                  </option>
                  {DEMO_USES.map((s) => (
                    <option key={s}>{s}</option>
                  ))}
                </select>
              </label>
              <label className="field">
                Anything we should know?
                <textarea name="message" maxLength={2000} rows={3} />
                <small>Optional. Your next match day, for example.</small>
              </label>
            </div>
            <div className="stack">
              <h2>Pick a time</h2>
              {free ? (
                <SlotPicker free={free} value={slot} onPick={setSlot} />
              ) : late ? (
                <p className="empty">{late.message}</p>
              ) : (
                <Bones n={7} />
              )}
            </div>
            <div className="demo-send">
              <p>
                {slot ? (
                  <>
                    <strong>{longDay(slot)}</strong>, {timeText(slot)}
                  </>
                ) : (
                  "Pick a day and a time to finish."
                )}
              </p>
              {error && (
                <p className="error" role="alert">
                  {error}
                </p>
              )}
              <button className="btn primary big" disabled={busy || !slot}>
                {busy ? "Booking" : "Book the demo"}
              </button>
              <p className="hint">
                We only use this to run the demo. More in the{" "}
                <Link className="link" href="/privacy">
                  Privacy Policy
                </Link>
                .
              </p>
            </div>
          </form>
        )}
        <section className="demo-plan">
          <h2>How the half hour goes</h2>
          <dl>
            {PLAN.map(([when, what]) => (
              <div key={when}>
                <dt>{when}</dt>
                <dd>{what}</dd>
              </div>
            ))}
          </dl>
        </section>
      </div>
    </main>
  );
}
