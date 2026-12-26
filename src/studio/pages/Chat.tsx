import { useState } from "react";
import type { BlockedMessage, StudioMessage } from "../../../shared/studio.ts";
import { api, type ApiError } from "../../lib/api.ts";
import { toast, useLoad } from "../../lib/hooks.ts";
import { agoText, Bones, plural } from "../../ui/bits.tsx";
import { PageHead, Trouble } from "./Overview.tsx";

/** What fans are saying, and what moderation stopped before anyone saw it. */
export default function Chat() {
  const { data, error, reload } = useLoad<{ messages: StudioMessage[]; blocked: BlockedMessage[] }>(
      "/studio/chat",
      5000,
    ),
    [tab, setTab] = useState<"sent" | "blocked">("sent");
  const act = async (run: () => Promise<unknown>, said: string) => {
    try {
      await run();
      toast(said, "good");
      void reload();
    } catch (e) {
      toast((e as ApiError).message, "bad");
    }
  };
  return (
    <>
      <PageHead title="Chat" about="Hiding a message removes it from every fan's screen at once.">
        <div className="switch" role="group" aria-label="Which messages">
          <button type="button" aria-pressed={tab === "sent"} onClick={() => setTab("sent")}>
            Sent
          </button>
          <button type="button" aria-pressed={tab === "blocked"} onClick={() => setTab("blocked")}>
            Blocked{data?.blocked.length ? ` ${data.blocked.length}` : ""}
          </button>
        </div>
      </PageHead>
      {error && !data ? (
        <Trouble message={error.message} again={reload} />
      ) : !data ? (
        <Bones n={8} />
      ) : tab === "sent" ? (
        data.messages.length ? (
          <ul className="mod-list">
            {data.messages.map((m) => (
              <li key={m.id} className={m.hidden ? "gone" : ""}>
                <div>
                  <p>
                    <strong>{m.name}</strong>
                    {m.role !== "fan" && <span className="badge">{m.role}</span>}
                    {m.mutedUntil && <span className="badge bad">Muted</span>}
                    <small>
                      {agoText(m.at)}, {m.matchId}
                    </small>
                  </p>
                  <p className="said">{m.text}</p>
                </div>
                <span className="row">
                  <button
                    type="button"
                    className="btn quiet small"
                    onClick={() =>
                      void act(
                        () => api("POST", `/studio/chat/${m.id}/hide`, { hidden: !m.hidden }),
                        m.hidden ? "The message is back." : "Hidden from everyone.",
                      )
                    }
                  >
                    {m.hidden ? "Show" : "Hide"}
                  </button>
                  {m.role === "fan" && !m.mutedUntil && (
                    <button
                      type="button"
                      className="btn plain small"
                      onClick={() =>
                        void act(
                          () => api("POST", `/studio/people/${m.userId}/mute`, { minutes: 10 }),
                          `${m.name} is muted for 10 minutes.`,
                        )
                      }
                    >
                      Mute 10 min
                    </button>
                  )}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="empty">No messages in the last 7 days.</p>
        )
      ) : data.blocked.length ? (
        <>
          <p className="hint">
            {plural(data.blocked.length, "message")} stopped before anyone saw it. The sender was asked to reword.
          </p>
          <ul className="mod-list">
            {data.blocked.map((m) => (
              <li key={m.id}>
                <div>
                  <p>
                    <strong>{m.name}</strong>
                    <span className="badge warn">
                      {m.caughtBy === "ai" ? "Caught by the AI" : "Caught by the word rules"}
                    </span>
                    <small>
                      {agoText(m.at)}, {m.matchId}
                    </small>
                  </p>
                  <p className="said">{m.text}</p>
                </div>
              </li>
            ))}
          </ul>
        </>
      ) : (
        <p className="empty">Nothing has been blocked in the last 7 days.</p>
      )}
    </>
  );
}
