import { useEffect, useRef, useState, type FormEvent } from "react";
import { api } from "../../lib/api.ts";
import { canListen, listen, speak } from "../../lib/device.ts";

interface Turn { id: number; q: string; a?: string; refused?: boolean; error?: string }
const IDEAS = ["Who is the top scorer?", "What was the most expensive over?", "Who got out last?", "How far was the longest six?"];

export function Ask({ matchId, compact }: { matchId: string; compact?: boolean }) {
  const [turns, setTurns] = useState<Turn[]>([]);
  const [text, setText] = useState("");
  const [hearing, setHearing] = useState(false);
  const [note, setNote] = useState("");
  const stop = useRef<(() => void) | null>(null);
  const log = useRef<HTMLDivElement>(null);
  const busy = turns.some((t) => !t.a && !t.error);
  useEffect(() => () => { stop.current?.(); window.speechSynthesis?.cancel(); }, []);
  useEffect(() => { log.current?.scrollTo({ top: log.current.scrollHeight }); }, [turns]);

  async function ask(q: string, aloud = false) {
    if (!q || busy) return;
    const id = Date.now();
    setText(""); setNote("");
    setTurns((t) => [...t, { id, q }].slice(compact ? -1 : -20));
    const finish = (patch: Partial<Turn>) => setTurns((t) => t.map((x) => (x.id === id ? { ...x, ...patch } : x)));
    try {
      const r = await api("POST", `/matches/${matchId}/ask`, { question: q });
      finish({ a: r.answer, refused: r.refused });
      if (aloud) speak(r.answer);
    } catch (err: any) { finish({ error: err.message }); }
  }
  function mic() {
    if (hearing) return stop.current?.();
    window.speechSynthesis?.cancel();
    setHearing(true); setNote("");
    try {
      stop.current = listen({
        words: setText,
        done: (q) => { setHearing(false); void ask(q, true); },
        error: (m) => { setHearing(false); setNote(m); },
      });
    } catch { setHearing(false); setNote("The microphone didn't start. Type your question instead."); }
  }
  const submit = (e: FormEvent) => { e.preventDefault(); void ask(text.trim()); };

  return (
    <div className={`ask ${compact ? "compact" : ""}`}>
      {(!compact || turns.length > 0) && (
        <div className="turns" ref={log} role="log" aria-label="Questions and answers">
          {!turns.length && <p className="hint">Ask about the score, a player, an over or a wicket. Answers come only from this match, so if the data doesn't have it, you'll be told.</p>}
          {turns.map((t) => (
            <div className="turn" key={t.id}>
              <p className="q">{t.q}</p>
              {t.a ? <p className={`a ${t.refused ? "refused" : ""}`}>{t.a}{"speechSynthesis" in window && <button className="btn text" onClick={() => speak(t.a!)} aria-label="Read this answer aloud">Listen</button>}</p>
                : t.error ? <p className="error" role="alert">{t.error}</p> : <p className="a waiting">Checking the scorebook</p>}
            </div>
          ))}
        </div>
      )}
      <div className="ideas">{IDEAS.slice(0, compact ? 3 : 4).map((q) => <button key={q} className="idea" disabled={busy} onClick={() => void ask(q)}>{q}</button>)}</div>
      <form className="line" onSubmit={submit}>
        <label className="sr" htmlFor={`ask-${compact ? "c" : "f"}`}>Your question</label>
        <input id={`ask-${compact ? "c" : "f"}`} value={text} maxLength={300} onChange={(e) => setText(e.target.value)} placeholder={hearing ? "Listening" : "Ask about this match"} autoComplete="off" enterKeyHint="send" />
        {canListen && <button type="button" className={`mic ${hearing ? "on" : ""}`} aria-pressed={hearing} aria-label={hearing ? "Stop listening" : "Ask by voice"} onClick={mic}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="3" width="6" height="11" rx="3" fill="currentColor" /><path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v3" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" /></svg></button>}
        <button className="btn primary" disabled={!text.trim() || busy}>Ask</button>
      </form>
      <p className="hint" role="status">{note || (!canListen && !compact ? "Voice questions work in Chrome, Edge and Safari." : "")}</p>
    </div>
  );
}
