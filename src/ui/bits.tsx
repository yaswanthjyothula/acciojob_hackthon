import type { CSSProperties, ReactNode } from "react";
import { ballMark, ballWords } from "../../shared/cricket.ts";
import type { Ball, Team } from "../../shared/types.ts";
import { toasts } from "../lib/hooks.ts";
import { kitStyle } from "../lib/kit.ts";
import { Link } from "../lib/nav.tsx";
import { useStore } from "../lib/store.ts";

export { Link };

export const Ball3 = () => (
  <svg viewBox="0 0 40 40" aria-hidden="true">
    <circle cx="20" cy="20" r="18" fill="var(--pink)" />
    <path
      d="M13 3.6c5 11 5 22 0 32.8M27 3.6c-5 11-5 22 0 32.8"
      fill="none"
      stroke="#fff"
      strokeWidth="2.4"
      strokeDasharray="3 2.6"
    />
  </svg>
);
export const Wordmark = ({ href = "/", words = "Krikbuzz Live" }) => (
  <Link href={href} className="wordmark" aria-label={`${words}, home`}>
    <Ball3 />
    {words}
  </Link>
);

/** A team's badge, drawn from its colour and short name, so a new team has one at once. */
export const Crest = ({ team, size = "" }: { team: Pick<Team, "short" | "colour">; size?: "" | "small" | "large" }) => (
  <span
    className={`crest ${size}`}
    aria-hidden="true"
    style={{
      background: `linear-gradient(105deg, #fff0 49.5%, #1b1a4b1c 50%), ${team.colour}`,
      color: (kitStyle(team.colour) as any)["--kit-ink"],
    }}
  >
    {team.short}
  </span>
);
/** Paints whatever is inside in one team's kit, whoever is batting. */
export const inKit = (colour: string) => kitStyle(colour) as CSSProperties;

type Marked = Pick<Ball, "isWicket" | "wicketKind" | "extraType" | "runs" | "runsBat">;
export const tone = (b: Marked) =>
  b.isWicket
    ? "wicket"
    : b.runsBat === 6
      ? "six"
      : b.runsBat === 4
        ? "four"
        : b.extraType
          ? "extra"
          : b.runs
            ? "run"
            : "dot";
export const Mark = ({ ball }: { ball: Marked }) => (
  <span className={`mark ${tone(ball)}`}>
    <span aria-hidden="true">{ballMark(ball)}</span>
    <span className="sr">{ballWords(ball)}</span>
  </span>
);

type InOver = Marked & Pick<Ball, "seq" | "innings" | "over" | "legal" | "overDone">;
/** The over being bowled, with a space for each ball still to come. */
export function OverStrip({ balls }: { balls: InOver[] }) {
  const last = balls.at(-1);
  const over = last ? balls.filter((b) => b.innings === last.innings && b.over === last.over) : [];
  const legal = over.filter((b) => b.legal).length;
  return (
    <ol className="strip" aria-label={last ? `Over ${last.over} so far` : "This over"}>
      {over.map((b) => (
        <li key={b.seq} className={b === last ? "is-new" : undefined}>
          <Mark ball={b} />
        </li>
      ))}
      {Array.from({ length: last?.overDone ? 0 : Math.max(0, 6 - legal) }, (_, i) => (
        <li key={`e${i}`} aria-hidden="true">
          <span className="mark empty" />
        </li>
      ))}
    </ol>
  );
}

export function Toasts() {
  const list = useStore(toasts);
  return (
    <div className="toasts" role="status">
      {list.map((t) => (
        <p key={t.id} className={`toast ${t.tone}`}>
          <span>{t.text}</span>
        </p>
      ))}
    </div>
  );
}

export const Message = ({ title, children }: { title: string; children: ReactNode }) => (
  <main className="message" id="content">
    <Wordmark />
    <h1>{title}</h1>
    {children}
  </main>
);
export const Bones = ({ n = 5 }) => (
  <div role="status" aria-label="Loading" style={{ display: "grid", gap: 12 }}>
    {Array.from({ length: n }, (_, i) => (
      <span key={i} className={`bone ${["w70", "", "w50", "", "w30"][i % 5]}`} />
    ))}
  </div>
);

const day = { day: "numeric", month: "short" } as const;
const clock = { hour: "numeric", minute: "2-digit" } as const;
export const dateText = (at: string | number, year = false) =>
  new Date(at).toLocaleDateString("en-IN", { ...day, ...(year ? { year: "numeric" } : {}) });
export const timeText = (at: string | number) => new Date(at).toLocaleTimeString("en-IN", clock);
/** "Today, 7:30 pm", "Tomorrow, 9:00 am" or "2 Jan, 9:00 am". */
export function whenText(at: string | number) {
  const d = new Date(at);
  const days = Math.round((new Date(d).setHours(0, 0, 0, 0) - new Date().setHours(0, 0, 0, 0)) / 86_400_000);
  return `${days === 0 ? "Today" : days === 1 ? "Tomorrow" : days === -1 ? "Yesterday" : dateText(at)}, ${timeText(at)}`;
}
export function agoText(at: string | number, now = Date.now()) {
  const s = Math.max(0, Math.round((now - new Date(at).getTime()) / 1000));
  return s < 5
    ? "just now"
    : s < 60
      ? `${s} s ago`
      : s < 3600
        ? `${Math.floor(s / 60)} min ago`
        : s < 86_400
          ? `${Math.floor(s / 3600)} h ago`
          : dateText(at);
}
export const plural = (n: number, one: string, many = `${one}s`) =>
  `${n.toLocaleString("en-IN")} ${n === 1 ? one : many}`;
