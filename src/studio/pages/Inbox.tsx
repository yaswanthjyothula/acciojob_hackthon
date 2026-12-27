import { useState } from "react";
import type { InboxItem } from "../../../shared/site.ts";
import { api, type ApiError } from "../../lib/api.ts";
import { toast, useLoad, useSession } from "../../lib/hooks.ts";
import { copy } from "../../lib/share.ts";
import { agoText, Bones } from "../../ui/bits.tsx";
import { Icon } from "../../ui/icons.tsx";
import { PageHead, Trouble } from "./Overview.tsx";

const KIND = {
  support: ["Question", ""],
  report: ["Security report", "bad"],
  reset: ["Forgotten password", "warn"],
} as const;

/** Everything people send from the public pages: questions, security reports and forgotten passwords. */
export default function Inbox() {
  const owner = useSession()!.user.role === "owner";
  const [done, setDone] = useState(false);
  const { data, error, reload } = useLoad<{ items: InboxItem[] }>(`/studio/inbox?done=${done ? 1 : 0}`, 10_000);
  const act = async (run: () => Promise<unknown>, said: string) => {
    try {
      await run();
      toast(said, "good");
      void reload();
    } catch (e) {
      toast((e as ApiError).message, "bad");
    }
  };
  const link = async (i: InboxItem) => {
    try {
      await copy(
        location.origin + (await api<{ path: string }>("POST", `/studio/people/${i.userId}/reset-link`)).path,
        "Reset link copied. Send it to them yourself. It works once, for an hour.",
      );
    } catch (e) {
      toast((e as ApiError).message, "bad");
    }
  };
  return (
    <>
      <PageHead title="Inbox" about="Questions, security reports and forgotten passwords from the public pages.">
        <div className="switch" role="group" aria-label="Which requests">
          <button type="button" aria-pressed={!done} onClick={() => setDone(false)}>
            Open
          </button>
          <button type="button" aria-pressed={done} onClick={() => setDone(true)}>
            Done
          </button>
        </div>
      </PageHead>
      {!owner && <p className="note">Email addresses are partly hidden. Only the owner sees them in full.</p>}
      {error && !data ? (
        <Trouble message={error.message} again={reload} />
      ) : !data ? (
        <Bones n={6} />
      ) : data.items.length ? (
        <ul className="mod-list">
          {data.items.map((i) => {
            const [name, tone] = KIND[i.kind];
            return (
              <li key={i.id}>
                <div>
                  <p>
                    <strong>{i.name || i.email}</strong>
                    <span className={`badge ${tone}`}>{name}</span>
                    <small>{agoText(i.at)}</small>
                  </p>
                  <p className="hint">{i.email}</p>
                  <dl className="answers">
                    {Object.entries(i.detail).map(([k, v]) => (
                      <div key={k}>
                        <dt>{k}</dt>
                        <dd>{v}</dd>
                      </div>
                    ))}
                  </dl>
                  {i.sealed && <p>Everybody can use this test login, so it can't open what other people wrote.</p>}
                </div>
                <span className="row" hidden={i.sealed}>
                  {i.kind === "reset" && owner && i.userId && (
                    <button type="button" className="btn quiet small" onClick={() => void link(i)}>
                      <Icon name="key" />
                      Copy a reset link
                    </button>
                  )}
                  {i.kind === "reset" && !i.userId && <span className="hint">No account has this email.</span>}
                  <button
                    type="button"
                    className="btn quiet small"
                    onClick={() =>
                      void act(
                        () => api("POST", `/studio/inbox/${i.id}`, { done: !i.done }),
                        i.done ? "Moved back to Open." : "Marked as done.",
                      )
                    }
                  >
                    {i.done ? "Reopen" : "Mark as done"}
                  </button>
                </span>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="empty">
          {done ? "Nothing has been marked as done yet." : "All clear. New requests appear here on their own."}
        </p>
      )}
    </>
  );
}
