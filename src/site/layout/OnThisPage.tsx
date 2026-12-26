import { useEffect, useState } from "react";

/** Which of these sections is being read now: the last one whose heading has passed the top of the page. */
export function useReading(ids: string[]) {
  const [here, setHere] = useState(ids[0]);
  const all = ids.join();
  useEffect(() => {
    const list = all.split(",").flatMap((id) => document.getElementById(id) ?? []);
    let frame = 0;
    const look = () => {
      frame = 0;
      const now = list.findLast((el) => el.getBoundingClientRect().top < 170) ?? list[0];
      if (now) setHere(now.id);
    };
    const soon = () => {
      frame ||= requestAnimationFrame(look);
    };
    look();
    addEventListener("scroll", soon, { passive: true });
    return () => {
      removeEventListener("scroll", soon);
      cancelAnimationFrame(frame);
    };
  }, [all]);
  return here;
}

/** Links to the headings of a long page, with the one being read marked. */
export function OnThisPage({
  items,
  label = "On this page",
}: {
  items: { id: string; title: string }[];
  label?: string;
}) {
  const here = useReading(items.map((i) => i.id));
  return (
    <nav className="on-page" aria-label={label}>
      <p>{label}</p>
      <ul>
        {items.map((i) => (
          <li key={i.id}>
            <a href={`#${i.id}`} aria-current={here === i.id ? "true" : undefined}>
              {i.title}
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}
