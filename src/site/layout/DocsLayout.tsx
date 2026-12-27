import { useMemo, useState, type ReactNode } from "react";
import "../../styles/docs.css";
import { Icon } from "../../ui/icons.tsx";
import { OnThisPage } from "./OnThisPage.tsx";

interface DocSection {
  id: string;
  title: string;
  words: string;
  body: ReactNode;
  parts: { id: string; title: string }[];
}

export interface DocGroup {
  title: string;
  sections: DocSection[];
}

/** Three columns: everything there is, the words, and where you are in them. On a phone the first becomes a list to open. */
export function DocsLayout({ groups, intro }: { groups: DocGroup[]; intro: ReactNode }) {
  const [search, setSearch] = useState("");
  const all = groups.flatMap((g) => g.sections);
  const term = search.trim().toLowerCase();
  const parts = useMemo(
    () => groups.flatMap((g) => g.sections.flatMap((s) => [{ id: s.id, title: s.title }, ...s.parts])),
    [groups],
  );
  const tree = (
    <>
      {groups.map((g) => {
        const list = g.sections.filter((s) => !term || `${s.title} ${s.words}`.toLowerCase().includes(term));
        return (
          !!list.length && (
            <div key={g.title}>
              <p>{g.title}</p>
              <ul>
                {list.map((s) => (
                  <li key={s.id}>
                    <a href={`#${s.id}`}>{s.title}</a>
                  </li>
                ))}
              </ul>
            </div>
          )
        );
      })}
      {term && !all.some((s) => `${s.title} ${s.words}`.toLowerCase().includes(term)) && (
        <p className="hint">Nothing mentions "{search}".</p>
      )}
    </>
  );
  const find = (
    <label className="search">
      <Icon name="search" />
      <span className="sr">Search the docs</span>
      <input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search the docs" />
    </label>
  );
  return (
    <main id="content" className="docs" tabIndex={-1}>
      <aside className="docs-tree" aria-label="Documentation">
        {find}
        {tree}
      </aside>
      <article className="docs-body">
        <header>{intro}</header>
        <details className="docs-jump fold">
          <summary>Contents</summary>
          {find}
          <div className="docs-tree-small">{tree}</div>
        </details>
        {all.map((s) => (
          <section key={s.id} id={s.id}>
            <h2>{s.title}</h2>
            {s.body}
          </section>
        ))}
      </article>
      <OnThisPage items={parts} />
    </main>
  );
}
