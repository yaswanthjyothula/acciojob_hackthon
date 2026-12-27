import type { ReactNode } from "react";
import "../../styles/company.css";
import { useLoad } from "../../lib/hooks.ts";
import { Link } from "../../ui/bits.tsx";
import { Icon, type IconName } from "../../ui/icons.tsx";
import { COMPANY } from "../content/company.ts";
import { ContactForm } from "../parts/ContactForm.tsx";
import { Table } from "../parts/Table.tsx";

type State = "In place" | "Not switched on yet" | "Planned";
const Badge = ({ state }: { state: State }) => (
  <span className={`badge ${state === "In place" ? "good" : ""}`}>{state}</span>
);

const out = (href: string, words: string) => (
  <a href={href} target="_blank" rel="noreferrer">
    {words}
  </a>
);

const ENCRYPTION: [IconName, string, string, ReactNode][] = [
  [
    "link",
    "On the way",
    "TLS 1.3",
    <>
      Every page, call and live feed is encrypted with TLS 1.3, or 1.2 for older phones. Plain connections are sent to
      the secure one. {out("https://vercel.com/docs/cdn-security/encryption", "How our host does it")}.
    </>,
  ],
  [
    "database",
    "Where it's kept",
    "AES-256",
    <>
      The database and its disks are encrypted with AES-256, in Mumbai.{" "}
      {out("https://supabase.com/security", "How our database provider does it")}.
    </>,
  ],
  [
    "key",
    "What we can't read",
    "Only a hash",
    <>
      Passwords are stored as salted scrypt hashes. API keys and recovery codes are hashed too. If you lose one we can't
      look it up, only replace it.
    </>,
  ],
];

const OTHER = "Google and GitHub login";
const LOGIN: [string, string, State][] = [
  ["Two-step login", "Codes from any authenticator app, with eight recovery codes. No code works twice.", "In place"],
  [
    OTHER,
    "So you don't need another password. It's refused if your account uses two-step login, because it would skip that step.",
    "In place",
  ],
  ["Guessing is slowed down", "Ten wrong passwords in ten minutes pause that email on that network.", "In place"],
  [
    "Roles checked by the server",
    "Your role is read from the database on every request, so taking it away works at once. Changing your password logs out every other device.",
    "In place",
  ],
  ["Activity log", "Who scored, corrected, hid or changed what in Studio, kept for 90 days.", "In place"],
  ["SSO with SAML", "Logging in through your organisation's own identity provider.", "Planned"],
];

const BACKUPS: [string, string, string, State][] = [
  [
    "Every ball",
    "Written once as it's bowled, and never overwritten. A correction is a new line.",
    "For good",
    "In place",
  ],
  ["Export of a match", "Whenever you like, as a spreadsheet or JSON", "As long as you keep the file", "In place"],
  ["Copy of the whole database", "Every day, automatically", "7 days", "Planned"],
  ["Practice restore", "Every three months, into an empty database", "The written result", "Planned"],
];

const COMPLIANCE: [string, ReactNode, string][] = [
  [
    "Digital Personal Data Protection Act, India",
    <>
      How we meet it is in the <Link href="/privacy">Privacy Policy</Link>.
    </>,
    "Built for it",
  ],
  [
    "GDPR",
    <>
      The same rights for everyone, and a <Link href="/dpa">Data Processing Agreement</Link> for organisations.
    </>,
    "Built for it",
  ],
  [
    "SOC 2 Type II",
    <>
      We have no report of our own. {out("https://vercel.com/docs/security/compliance", "Vercel")} and{" "}
      {out("https://supabase.com/security", "Supabase")}, which run our servers and database, publish theirs.
    </>,
    "Not started",
  ],
  ["ISO 27001", "We hold no certificate.", "Not started"],
];

export default function Security() {
  const { data: ready } = useLoad<Record<"google" | "github", boolean>>("/auth/providers");
  return (
    <main id="content" className="trust" tabIndex={-1}>
      <header className="band">
        <div className="page-head">
          <h1>Security and trust</h1>
          <p className="lede">
            What protects your account and your scores today, and what doesn't exist yet. Both lists are complete.
          </p>
        </div>
        <ul className="trust-three">
          {ENCRYPTION.map(([icon, where, what, text]) => (
            <li key={where}>
              <Icon name={icon} />
              <p>{where}</p>
              <h2>{what}</h2>
              <p>{text}</p>
            </li>
          ))}
        </ul>
      </header>
      <section className="band trust-part">
        <h2>Logging in</h2>
        <ul className="rows">
          {LOGIN.map(([name, text, state]) => (
            <li key={name}>
              <span>
                <strong>{name}</strong>
                <small>{text}</small>
              </span>
              <Badge
                state={name === OTHER && ready && !ready.google && !ready.github ? "Not switched on yet" : state}
              />
            </li>
          ))}
        </ul>
      </section>
      <section className="band trust-part">
        <h2>Backups</h2>
        <Table
          head={["What", "How often", "Kept", "State"]}
          labels={[2]}
          rows={BACKUPS.map(([what, often, kept, state]) => [what, often, kept, <Badge key={what} state={state} />])}
        />
        <p className="hint">
          The daily copy comes with our database's paid plan. Until then, export the matches you can't afford to lose.
        </p>
      </section>
      <section className="band trust-part">
        <h2>Compliance</h2>
        <ul className="rows">
          {COMPLIANCE.map(([name, text, state]) => (
            <li key={name}>
              <span>
                <strong>{name}</strong>
                <small>{text}</small>
              </span>
              <span className={`badge ${state === "Built for it" ? "good" : ""}`}>{state}</span>
            </li>
          ))}
        </ul>
        <p className="hint">
          Everyone who handles data for us is on the{" "}
          <Link className="link" href="/subprocessors">
            list of subprocessors
          </Link>
          .
        </p>
      </section>
      <section id="report" className="trust-report">
        <div className="band">
          <div className="stack">
            <h2>Found a hole? Tell us first</h2>
            <p>
              We'll write back within three working days, keep you posted while we fix it, and thank you by name in the
              changelog if you'd like that.
              {COMPANY.securityEmail && (
                <>
                  {" "}
                  You can also write to <a href={`mailto:${COMPANY.securityEmail}`}>{COMPANY.securityEmail}</a>.
                </>
              )}
            </p>
            <ul className="ticks">
              {[
                "Use your own account and your own practice match.",
                "Stop as soon as you can see someone else's data, and don't keep it.",
                "No flooding, and nothing that spoils a live match.",
                "Give us 90 days before you publish.",
              ].map((t) => (
                <li key={t}>
                  <Icon name="check" />
                  {t}
                </li>
              ))}
            </ul>
            <p>Stay within those and we won't take action against you, or ask anyone else to.</p>
          </div>
          <div className="card">
            <h3>Report a problem</h3>
            <ContactForm
              kind="report"
              label="What did you find?"
              hint="The steps to see it matter most. Please leave out other people's data."
              button="Send the report"
              done="Thank you. A person reads every report."
            />
          </div>
        </div>
      </section>
    </main>
  );
}
