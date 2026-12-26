import type { ReactNode } from "react";
import "../../styles/legal.css";
import { Link } from "../../lib/nav.tsx";
import { OnThisPage } from "./OnThisPage.tsx";

export interface LegalSection { id: string; title: string; body: ReactNode }
const DOCS = [["/privacy", "Privacy"], ["/terms", "Terms"], ["/acceptable-use", "Acceptable use"], ["/dpa", "Data processing"], ["/subprocessors", "Subprocessors"]] as const;

/** One readable column, with a table of contents that stays in view. */
export function LegalLayout({ title, updated, intro, sections }: { title: string; updated: string; intro: ReactNode; sections: LegalSection[] }) {
  return (
    <main id="content" className="legal" tabIndex={-1}>
      <nav className="legal-tabs scroll-x" aria-label="Legal documents">{DOCS.map(([href, name]) => <Link key={href} href={href}>{name}</Link>)}</nav>
      <header><h1>{title}</h1><p className="muted">In force from {updated}</p><div className="lede">{intro}</div></header>
      <div className="legal-body"><OnThisPage items={sections} label="Contents" /><article>{sections.map((s) => <section key={s.id} id={s.id}><h2>{s.title}</h2>{s.body}</section>)}</article></div>
    </main>
  );
}
