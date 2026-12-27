import { useState, type FormEvent } from "react";
import {
  HOOK_EVENTS,
  type ApiKey,
  type Delivery,
  type Hook,
  type HookEvent,
  type HookKind,
} from "../../../shared/site.ts";
import type { StudioMatch } from "../../../shared/studio.ts";
import { api, type ApiError } from "../../lib/api.ts";
import { toast, useLoad } from "../../lib/hooks.ts";
import { Link } from "../../lib/nav.tsx";
import { copy } from "../../lib/share.ts";
import { agoText, Bones, plural } from "../../ui/bits.tsx";
import { Icon } from "../../ui/icons.tsx";
import { Sheet } from "../../ui/Sheet.tsx";
import { PageHead, Trouble } from "./Overview.tsx";

const KINDS: [HookKind, string, string][] = [
  ["slack", "Slack", "https://hooks.slack.com/services/..."],
  ["discord", "Discord", "https://discord.com/api/webhooks/..."],
  ["zapier", "Zapier", "https://hooks.zapier.com/hooks/catch/..."],
  ["webhook", "Webhook", "https://your-server.com/cricket"],
];

const EVENT: Record<HookEvent, string> = {
  wicket: "Wickets",
  over: "Every over",
  innings: "End of an innings",
  result: "The result",
};

const say = (e: unknown) => toast((e as ApiError).message, "bad");

/** Sending match events to other programs, and letting other programs in. */
export default function Connections() {
  const hooks = useLoad<{ hooks: Hook[] }>("/studio/hooks", 6000);
  const keys = useLoad<{ keys: ApiKey[] }>("/studio/keys");
  const [open, setOpen] = useState<"hook" | "key" | Hook | null>(null);
  const [secret, setSecret] = useState<{ title: string; value: string; about: string } | null>(null);
  const reload = () => {
    void hooks.reload();
    void keys.reload();
  };
  const gone = async (path: string, said: string) => {
    try {
      await api("DELETE", path);
      toast(said, "good");
      setOpen(null);
      reload();
    } catch (e) {
      say(e);
    }
  };
  const problem = (!hooks.data && hooks.error) || (!keys.data && keys.error);
  if (problem) return <Trouble message={problem.message} again={reload} />;
  return (
    <>
      <PageHead title="Connections" about="Send wickets, overs and results to other apps, or let your own program in.">
        <Link className="btn quiet" href="/integrations">
          See what connects
        </Link>
      </PageHead>
      <section>
        <div className="row between">
          <h2>Where events go</h2>
          <button type="button" className="btn primary" onClick={() => setOpen("hook")}>
            <Icon name="plus" />
            Connect an app
          </button>
        </div>
        {!hooks.data ? (
          <Bones n={3} />
        ) : hooks.data.hooks.length ? (
          <ul className="mod-list">
            {hooks.data.hooks.map((h) => (
              <li key={h.id}>
                <div>
                  <p>
                    <strong>{KINDS.find(([k]) => k === h.kind)![1]}</strong>
                    {h.failed > 0 && <span className="badge bad">{plural(h.failed, "failure")}</span>}
                    {h.waiting > 0 && <span className="badge warn">{h.waiting} waiting</span>}
                    <small>{h.match ?? "All your matches"}</small>
                  </p>
                  <p className="hint">
                    {h.events.map((e) => EVENT[e]).join(", ")}. {plural(h.sent, "message")} sent.
                  </p>
                  <code>{h.url}</code>
                </div>
                <span className="row">
                  <button
                    type="button"
                    className="btn quiet small"
                    onClick={async () => {
                      try {
                        const r = await api<{ state: string; code: number | null; answer: string | null }>(
                          "POST",
                          `/studio/hooks/${h.id}/test`,
                        );
                        toast(
                          r.state === "sent"
                            ? "The test message arrived."
                            : `It didn't arrive: ${r.answer ?? "no answer"}.`,
                          r.state === "sent" ? "good" : "bad",
                        );
                        void hooks.reload();
                      } catch (e) {
                        say(e);
                      }
                    }}
                  >
                    Send a test
                  </button>
                  <button type="button" className="btn quiet small" onClick={() => setOpen(h)}>
                    History
                  </button>
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="empty">Nothing is connected yet. Slack takes about two minutes.</p>
        )}
      </section>
      <section>
        <div className="row between">
          <h2>API keys</h2>
          <button type="button" className="btn quiet" onClick={() => setOpen("key")}>
            <Icon name="key" />
            New key
          </button>
        </div>
        <p className="hint">
          A key can do what you can do. Give each program its own, so you can take one back without breaking the rest.{" "}
          <Link className="link" href="/docs#api-keys">
            How to use one
          </Link>
        </p>
        {!keys.data ? (
          <Bones n={2} />
        ) : keys.data.keys.length ? (
          <ul className="rows">
            {keys.data.keys.map((k) => (
              <li key={k.id}>
                <span>
                  <strong>{k.name}</strong> <code>{k.start}…</code>
                  <small className="hint">{k.usedAt ? `Last used ${agoText(k.usedAt)}` : "Never used"}</small>
                </span>
                <button
                  type="button"
                  className="btn plain small"
                  onClick={() => void gone(`/studio/keys/${k.id}`, `${k.name} no longer works.`)}
                >
                  Revoke
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="empty">No keys yet.</p>
        )}
      </section>
      {open === "hook" && (
        <NewHook
          onClose={() => setOpen(null)}
          onDone={(made) => {
            setOpen(null);
            reload();
            if (made)
              setSecret({
                title: "Your signing secret",
                value: made,
                about: "Use it to check that a message came from us. This is the only time it is shown.",
              });
            else toast("Connected. Send a test to see it arrive.", "good");
          }}
        />
      )}
      {open === "key" && (
        <Sheet title="New API key" onClose={() => setOpen(null)}>
          <form
            className="stack"
            onSubmit={async (e) => {
              e.preventDefault();
              const name = new FormData(e.currentTarget).get("name");
              try {
                const { key } = await api<{ key: string }>("POST", "/studio/keys", { name });
                setOpen(null);
                setSecret({
                  title: "Your new key",
                  value: key,
                  about: "Copy it now. It is stored only as a hash, so it can't be shown again.",
                });
                void keys.reload();
              } catch (err) {
                say(err);
              }
            }}
          >
            <label className="field">
              What is it for?
              <input name="name" required maxLength={40} placeholder="Clubhouse scoreboard" />
            </label>
            <button className="btn primary big">Make the key</button>
          </form>
        </Sheet>
      )}
      {secret && (
        <Sheet title={secret.title} onClose={() => setSecret(null)}>
          <p className="muted">{secret.about}</p>
          <p className="copy-line">
            <code>{secret.value}</code>
          </p>
          <div className="sheet-foot">
            <button type="button" className="btn quiet" onClick={() => setSecret(null)}>
              I've saved it
            </button>
            <button type="button" className="btn primary" onClick={() => void copy(secret.value)}>
              <Icon name="copy" />
              Copy
            </button>
          </div>
        </Sheet>
      )}
      {open && typeof open === "object" && (
        <History
          hook={open}
          onClose={() => setOpen(null)}
          onRemove={() => void gone(`/studio/hooks/${open.id}`, "Disconnected.")}
        />
      )}
    </>
  );
}

function NewHook({ onClose, onDone }: { onClose(): void; onDone(secret: string | null): void }) {
  const { data } = useLoad<{ matches: StudioMatch[] }>("/studio/matches");
  const mine = data?.matches.filter((m) => m.can.score) ?? [];
  const [kind, setKind] = useState<HookKind>("slack");
  const [events, setEvents] = useState<HookEvent[]>(["wicket", "innings", "result"]);
  const [problem, setProblem] = useState("");
  const [busy, setBusy] = useState(false);
  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setProblem("");
    const f = new FormData(e.currentTarget);
    try {
      const r = await api<{ secret: string }>("POST", "/studio/hooks", {
        kind,
        url: f.get("url"),
        matchId: f.get("match") || null,
        events,
      });
      onDone(kind === "webhook" ? r.secret : null);
    } catch (err) {
      setProblem((err as ApiError).message);
      setBusy(false);
    }
  }
  return (
    <Sheet title="Connect an app" onClose={onClose}>
      <form className="stack" onSubmit={save}>
        <div className="tiles two">
          {KINDS.map(([k, name]) => (
            <button key={k} type="button" className="tile" aria-pressed={kind === k} onClick={() => setKind(k)}>
              <strong>{name}</strong>
            </button>
          ))}
        </div>
        <label className="field">
          Address
          <input name="url" type="url" required placeholder={KINDS.find(([k]) => k === kind)![2]} />
          <small>
            {kind === "webhook" ? (
              "We send signed JSON here with POST. It must start with https."
            ) : (
              <>
                Not sure where to find it?{" "}
                <Link className="link" href={`/integrations/${kind}`}>
                  Three steps
                </Link>
              </>
            )}
          </small>
        </label>
        <label className="field">
          Which match
          <select name="match">
            <option value="">All the matches I made</option>
            {mine.map((m) => (
              <option key={m.id} value={m.id}>
                {m.title}
              </option>
            ))}
          </select>
        </label>
        <fieldset className="choose">
          <legend>Tell it about</legend>
          <div className="chips">
            {HOOK_EVENTS.map((ev) => (
              <button
                key={ev}
                type="button"
                className="chip"
                aria-pressed={events.includes(ev)}
                onClick={() => setEvents(events.includes(ev) ? events.filter((x) => x !== ev) : [...events, ev])}
              >
                {EVENT[ev]}
              </button>
            ))}
          </div>
        </fieldset>
        {problem && (
          <p className="error" role="alert">
            {problem}
          </p>
        )}
        <button className="btn primary big" disabled={busy || !events.length}>
          Connect
        </button>
      </form>
    </Sheet>
  );
}

function History({ hook, onClose, onRemove }: { hook: Hook; onClose(): void; onRemove(): void }) {
  const { data } = useLoad<{ deliveries: Delivery[] }>(`/studio/hooks/${hook.id}/deliveries`, 4000);
  return (
    <Sheet title="Delivery history" wide onClose={onClose}>
      <code>{hook.url}</code>
      {!data ? (
        <Bones n={4} />
      ) : data.deliveries.length ? (
        <div className="scroll-x" tabIndex={0} role="region" aria-label="Deliveries">
          <table>
            <thead>
              <tr>
                <th>Event</th>
                <th>When</th>
                <th>Result</th>
                <th className="n">Tries</th>
                <th className="n">Time</th>
              </tr>
            </thead>
            <tbody>
              {data.deliveries.map((d) => (
                <tr key={d.id}>
                  <th>{d.event === "test" ? "Test" : EVENT[d.event]}</th>
                  <td>{agoText(d.at)}</td>
                  <td>
                    <span className={`badge ${d.state === "sent" ? "good" : d.state === "failed" ? "bad" : "warn"}`}>
                      {d.state === "sent"
                        ? `Arrived, ${d.code}`
                        : d.state === "failed"
                          ? (d.answer ?? "Gave up")
                          : "Waiting"}
                    </span>
                  </td>
                  <td className="n">{d.tries}</td>
                  <td className="n">{d.ms === null ? "–" : `${d.ms} ms`}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="empty">Nothing sent yet.</p>
      )}
      <div className="sheet-foot">
        <button type="button" className="btn danger" onClick={onRemove}>
          Disconnect
        </button>
      </div>
    </Sheet>
  );
}
