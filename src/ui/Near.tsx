import { useEffect, useRef, useState, type ReactNode } from "react";

/** Shows its children only once they are near the screen, so visitors who never scroll don't fetch their code. */
export function Near({ children, height }: { children: ReactNode; height: number }) {
  const box = useRef<HTMLDivElement>(null);
  const [near, setNear] = useState(false);
  useEffect(() => {
    const watch = new IntersectionObserver(
      ([e]) => {
        if (e?.isIntersecting) {
          setNear(true);
          watch.disconnect();
        }
      },
      { rootMargin: "500px" },
    );
    watch.observe(box.current!);
    return () => watch.disconnect();
  }, []);
  return (
    <div ref={box} style={near ? undefined : { minHeight: height }}>
      {near && children}
    </div>
  );
}
