import { useEffect, useState } from "react";

/** Links to the headings of a long page, with the one being read marked. */
export function OnThisPage({ items, label = "On this page" }: { items: { id: string; title: string }[]; label?: string }) {
  const [here, setHere] = useState(items[0]?.id);
  const ids = items.map((i) => i.id).join();
  useEffect(() => {
    const seen = new Map<string, boolean>(), list = ids.split(",");
    const watch = new IntersectionObserver((entries) => {
      for (const e of entries) seen.set(e.target.id, e.isIntersecting);
      const first = list.find((id) => seen.get(id));
      if (first) setHere(first);
    }, { rootMargin: "-90px 0px -60% 0px" });
    for (const id of list) { const el = document.getElementById(id); if (el) watch.observe(el); }
    return () => watch.disconnect();
  }, [ids]);
  return <nav className="on-page" aria-label={label}><p>{label}</p><ul>{items.map((i) => <li key={i.id}><a href={`#${i.id}`} aria-current={here === i.id ? "true" : undefined}>{i.title}</a></li>)}</ul></nav>;
}
