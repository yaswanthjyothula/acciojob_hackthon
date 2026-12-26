import { useEffect, useLayoutEffect, useRef, useState } from "react";
import "../styles/headline.css";
import { useCalm } from "../lib/hooks.ts";

/**
 * Lines of lettering, each one stretched or squeezed until all are the same width. The typeface goes
 * from half to one and a half times its normal width, so no letter is ever distorted. A new `beat`
 * sends a wave through the letters, the way a crowd does it, and so does touching them.
 */
export function Headline({
  lines,
  beat = 0,
  as: Tag = "h1",
  onTouch,
}: {
  lines: string[];
  beat?: number;
  as?: "h1" | "h2";
  onTouch?(): void;
}) {
  const box = useRef<HTMLHeadingElement>(null);
  const calm = useCalm();
  const [wave, setWave] = useState({ n: 0, from: 0 });
  const text = lines.join(" ");

  useLayoutEffect(() => {
    const el = box.current!;
    const fit = () => {
      const width = el.clientWidth;
      for (const line of el.children as Iterable<HTMLElement>) {
        let lo = 50;
        let hi = 150;
        for (let i = 0; i < 8; i++) {
          const mid = (lo + hi) / 2;
          line.style.fontStretch = `${mid}%`;
          if (line.offsetWidth > width) hi = mid;
          else lo = mid;
        }
        line.style.fontStretch = `${lo}%`;
      }
    };
    fit();
    const watch = new ResizeObserver(fit);
    watch.observe(el);
    void document.fonts.ready.then(fit);
    return () => watch.disconnect();
  }, [text]);
  useEffect(() => {
    if (beat) setWave((w) => ({ n: w.n + 1, from: 0 }));
  }, [beat]);

  let at = 0;
  return (
    <Tag ref={box} className="headline" aria-label={text}>
      {lines.map((line) => (
        <span key={line} className="headline-line" aria-hidden="true">
          {[...line].map((c) => {
            const i = at++;
            return (
              <span
                key={`${i}.${wave.n}`}
                className={wave.n && !calm ? "waving" : ""}
                style={{ "--i": Math.abs(i - wave.from) } as object}
                onPointerDown={() => {
                  setWave((w) => ({ n: w.n + 1, from: i }));
                  onTouch?.();
                }}
              >
                {c}
              </span>
            );
          })}
        </span>
      ))}
    </Tag>
  );
}
