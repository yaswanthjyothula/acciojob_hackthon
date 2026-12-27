import type { SiteStatus } from "../../../shared/site.ts";
import { useLoad } from "../../lib/hooks.ts";
import { Link } from "../../lib/nav.tsx";
import { Wordmark } from "../../ui/bits.tsx";
import { SOLUTIONS } from "../content/solutions.ts";

const GROUPS: [string, [string, string][]][] = [
  [
    "Product",
    [
      ["/match/demo", "Live match"],
      ["/matches", "All matches"],
      ["/features", "Features"],
      ["/integrations", "Integrations"],
      ["/studio", "Studio"],
      ["/changelog", "Changelog"],
    ],
  ],
  ["Solutions", SOLUTIONS.map((s) => [`/solutions/${s.slug}`, s.name])],
  [
    "Developers",
    [
      ["/docs", "Documentation"],
      ["/docs#live-feed", "Live feed"],
      ["/docs#webhooks", "Webhooks"],
      ["/status", "System status"],
    ],
  ],
  [
    "Company",
    [
      ["/about", "About"],
      ["/support", "Support"],
      ["/security", "Security"],
    ],
  ],
  [
    "Legal",
    [
      ["/privacy", "Privacy"],
      ["/terms", "Terms"],
      ["/acceptable-use", "Acceptable use"],
      ["/dpa", "Data processing"],
      ["/subprocessors", "Subprocessors"],
      ["/unsubscribe", "Email preferences"],
    ],
  ],
];

export const summary = (s: SiteStatus) => {
  const down = s.parts.filter((p) => p.now === "down");
  const unknown = s.parts.every((p) => p.now === "unknown");
  return unknown
    ? { ok: false, text: "Waiting for the first check" }
    : down.length
      ? { ok: false, text: `${down.map((p) => p.name).join(" and ")} ${down.length > 1 ? "have" : "has"} a problem` }
      : { ok: true, text: "All systems operational" };
};

export function Footer() {
  const { data } = useLoad<SiteStatus>("/site/status");
  const now = data && summary(data);
  return (
    <footer className="foot dark">
      <div className="foot-top">
        <div className="foot-brand">
          <Wordmark />
          <p>Live cricket for fans, and the scoring desk behind it.</p>
          {now && (
            <Link href="/status" className="foot-status">
              <span className={`light ${now.ok ? "ok" : "warn"}`} />
              {now.text}
            </Link>
          )}
        </div>
        <nav aria-label="Footer">
          {GROUPS.map(([name, links]) => (
            <div key={name}>
              <h2>{name}</h2>
              <ul>
                {links.map(([href, label]) => (
                  <li key={href}>
                    <Link href={href}>{label}</Link>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </nav>
      </div>
      <p className="foot-end">
        The teams and players in the demo are invented. Not connected to any league, broadcaster or cricket board.
      </p>
    </footer>
  );
}
