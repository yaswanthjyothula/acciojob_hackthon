import { useEffect, useRef, useState, type FormEvent } from "react";
import { api, type ApiError } from "../../lib/api.ts";
import { canListen, canSpeak, hush, listen, speak } from "../../lib/device.ts";
import { Icon } from "../../ui/icons.tsx";

interface Turn {
  id: number;
  q: string;
  a?: string;
  refused?: boolean;
  error?: string;
}

const IDEAS = [
  "Who is the top scorer?",
  "What was the most expensive over?",
  "Who got out last?",
  "How far was the longest six?",
];

/** Questions about one match, typed or spoken. The server answers from the stored balls, or says it can't. */
export function Ask({ matchId, compact }: { matchId: string; compact?: boolean }) {
  const [turns, setTurns] = useState<Turn[]>([]);
  const [text, setText] = useState("");
  const [hearing, setHearing] = useState(false);
  const [note, setNote] = useState("");
  const stop = useRef<(() => void) | null>(null);
  const log = useRef<HTMLDivElement>(null);
  const busy = turns.some((t) => !t.a && !t.error);
  useEffect(
    () => () => {
      stop.current?.();
      hush();
    },
    [],
  );
  useEffect(() => {
    log.current?.scrollTo({ top: log.current.scrollHeight });
  }, [turns]);

  async function ask(q: string, aloud = false) {
    if (!q || busy) return;
    const id = Date.now();
    setText("");
    setNote("");
    setTurns((t) => [...t, { id, q }].slice(compact ? -1 : -20));
    const finish = (patch: Partial<Turn>) => setTurns((t) => t.map((x) => (x.id === id ? { ...x, ...patch } : x)));
    try {
      const r = await api<{ answer: string; refused: boolean }>("POST", `/matches/${matchId}/ask`, { question: q });
      finish({ a: r.answer, refused: r.refused });
      if (aloud) speak(r.answer);
    } catch (err) {
      finish({ error: (err as ApiError).message });
    }
  }
  function mic() {
    if (hearing) return stop.current?.();
    hush();
    setHearing(true);
    setNote("");
    try {
      stop.current = listen({
        words: setText,
        done: (q) => {
          setHearing(false);
          void ask(q, true);
        },
        error: (m) => {
          setHearing(false);
          setNote(m);
        },
      });
    } catch {
      setHearing(false);
      setNote("The microphone didn't start. Type your question instead.");
    }
  }
  const submit = (e: FormEvent) => {
    e.preventDefault();
    void ask(text.trim());
  };

  return (
    <div className="ask">
      <div className="turns" ref={log} role="log" aria-label="Questions and answers">
        {!turns.length && (
          <p className="hint">
            Ask about the score, a player, an over or a wicket. Answers come only from this match, so if the book
            doesn't have it, you'll be told.
          </p>
        )}
        {turns.map((t) => (
          <div className="turn" key={t.id}>
            <p className="asked">{t.q}</p>
            {t.a ? (
              <p className={`answer ${t.refused ? "refused-answer" : ""}`}>
                <span>{t.a}</span>
                {canSpeak && (
                  <button
                    type="button"
                    className="icon-btn"
                    onClick={() => speak(t.a!)}
                    aria-label="Read this answer aloud"
                  >
                    <Icon name="sound" />
                  </button>
                )}
              </p>
            ) : t.error ? (
              <p className="error" role="alert">
                {t.error}
              </p>
            ) : (
              <p className="answer waiting">
                <span>Checking the scorebook</span>
              </p>
            )}
          </div>
        ))}
      </div>
      <div className="chips ideas">
        {IDEAS.slice(0, compact ? 3 : 4).map((q) => (
          <button type="button" key={q} className="chip" disabled={busy} onClick={() => void ask(q)}>
            {q}
          </button>
        ))}
      </div>
      <form className="say" onSubmit={submit}>
        <label className="sr" htmlFor="ask-text">
          Your question
        </label>
        <input
          id="ask-text"
          className="input"
          value={text}
          maxLength={300}
          onChange={(e) => setText(e.target.value)}
          placeholder={hearing ? "Listening" : "Ask about this match"}
          autoComplete="off"
          enterKeyHint="send"
        />
        {canListen && (
          <button
            type="button"
            className={`icon-btn mic ${hearing ? "on" : ""}`}
            aria-pressed={hearing}
            aria-label={hearing ? "Stop listening" : "Ask by voice"}
            onClick={mic}
          >
            <Icon name="mic" />
          </button>
        )}
        <button className="btn primary" disabled={!text.trim() || busy}>
          Ask
        </button>
      </form>
      {(note || !canListen) && (
        <p className="hint" role="status">
          {note || "Voice questions work in Chrome, Edge and Safari."}
        </p>
      )}
    </div>
  );
}
