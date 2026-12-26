import type { AnchorHTMLAttributes, MouseEvent } from "react";
import { ballMark, ballWords } from "../../shared/cricket.ts";
import type { Ball } from "../../shared/types.ts";
import { go, toasts, useStore } from "../lib/hooks.ts";

export function Link({ href, onClick, ...rest }: AnchorHTMLAttributes<HTMLAnchorElement> & { href: string }) {
  return <a href={href} {...rest} onClick={(e: MouseEvent<HTMLAnchorElement>) => {
    onClick?.(e);
    if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.shiftKey || e.button) return;
    e.preventDefault(); go(href);
  }} />;
}

export const Wordmark = () => (
  <Link href="/" className="wordmark" aria-label="Krikbuzz Live, home">
    <svg viewBox="0 0 40 40" aria-hidden="true"><circle cx="20" cy="20" r="18" fill="var(--pink)" /><path d="M13 3.6c5 11 5 22 0 32.8M27 3.6c-5 11-5 22 0 32.8" fill="none" stroke="var(--flood)" strokeWidth="2.2" strokeDasharray="3 2.6" /></svg>
    Krikbuzz Live
  </Link>
);

/** Numerals on tin plates, like a scoreboard changed by hand. Only the plates that change turn over. */
export function Plates({ text, label, size }: { text: string; label: string; size?: "big" }) {
  return (
    <span className={`plates ${size ?? ""}`}>
      <span className="sr">{label}</span>
      {[...text].map((ch, i) => /\d/.test(ch)
        ? <span className="plate" aria-hidden="true" key={text.length - i}><span className="digit" key={ch}>{ch}</span></span>
        : <span className="slash" aria-hidden="true" key={text.length - i}>{ch}</span>)}
    </span>
  );
}

export const tone = (b: Ball) => (b.isWicket ? "wicket" : b.runsBat === 6 ? "six" : b.runsBat === 4 ? "four" : b.extraType ? "extra" : b.runs ? "run" : "dot");
export const Mark = ({ ball }: { ball: Ball }) => (
  <span className={`mark ${tone(ball)}`}><span aria-hidden="true">{ballMark(ball)}</span><span className="sr">{ballWords(ball)}</span></span>
);

export function OverStrip({ balls }: { balls: Ball[] }) {
  const last = balls.at(-1);
  const over = last ? balls.filter((b) => b.innings === last.innings && b.over === last.over) : [];
  const legal = over.filter((b) => b.legal).length;
  return (
    <ol className="strip" aria-label={last ? `Over ${last.over} so far` : "This over"}>
      {over.map((b) => <li key={b.seq}><Mark ball={b} /></li>)}
      {Array.from({ length: last?.overDone ? 0 : Math.max(0, 6 - legal) }, (_, i) => <li key={`e${i}`} aria-hidden="true"><span className="mark empty" /></li>)}
    </ol>
  );
}

export function Toasts() {
  const list = useStore(toasts);
  return <div className="toasts" role="status">{list.map((t) => <p key={t.id} className={`toast ${t.tone}`}>{t.text}</p>)}</div>;
}
