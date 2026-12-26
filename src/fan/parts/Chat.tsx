import { useEffect, useRef, useState, type FormEvent } from "react";
import { api, ApiError, getSession } from "../../lib/api.ts";
import { useNow, useSession } from "../../lib/hooks.ts";
import type { LiveState } from "../../lib/live.ts";
import { signIn } from "../../ui/Auth.tsx";
import { agoText } from "../../ui/bits.tsx";

export function Chat({ live }: { live: LiveState }) {
  const session = useSession();
  const [text, setText] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [until, setUntil] = useState(0);
  const now = useNow(1000);
  const box = useRef<HTMLDivElement>(null);
  const pinned = useRef(true);
  useEffect(() => {
    if (pinned.current) box.current?.scrollTo({ top: box.current.scrollHeight });
  }, [live.chat]);
  const wait = Math.ceil((until - now) / 1000);

  async function send(e: FormEvent) {
    e.preventDefault();
    const t = text.trim();
    if (!t || busy) return;
    if (!getSession() && !(await signIn("Create an account to chat with other fans."))) return;
    setBusy(true);
    setError("");
    try {
      await api("POST", `/matches/${live.match!.id}/chat`, { text: t });
      setText("");
      pinned.current = true;
    } catch (err) {
      const x = err as ApiError; // the text stays in the box, so nothing typed is lost
      if (x.retryAfterMs) setUntil(Date.now() + x.retryAfterMs);
      else setError(x.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="chat">
      <div
        className="messages"
        ref={box}
        role="log"
        aria-label="Match chat"
        tabIndex={0}
        onScroll={(e) => {
          const b = e.currentTarget;
          pinned.current = b.scrollHeight - b.scrollTop - b.clientHeight < 40;
        }}
      >
        {live.chat.length ? (
          live.chat.map((m) => (
            <p key={m.id} className={`msg ${m.userId === session?.user.id ? "mine" : ""}`}>
              <strong>{m.name}</strong>
              <span>{m.text}</span>
              <small>{agoText(m.at, now)}</small>
            </p>
          ))
        ) : (
          <p className="hint">No messages yet. Say what you think of that last ball.</p>
        )}
      </div>
      {(error || wait > 0) && (
        <p className="error" role="alert">
          {wait > 0 ? `That's 5 messages in 10 seconds. You can send again in ${wait} s.` : error}
        </p>
      )}
      <form className="say" onSubmit={send}>
        <label className="sr" htmlFor="chat-text">
          Message
        </label>
        <input
          id="chat-text"
          className="input"
          value={text}
          maxLength={280}
          onChange={(e) => {
            setText(e.target.value);
            setError("");
          }}
          placeholder="Message other fans"
          autoComplete="off"
          enterKeyHint="send"
        />
        <button className="btn primary" disabled={!text.trim() || busy || wait > 0}>
          Send
        </button>
      </form>
    </div>
  );
}
