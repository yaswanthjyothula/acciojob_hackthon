import type { InningsCard } from "../../../shared/types.ts";
import { inKit } from "../../ui/bits.tsx";

/** What happened in one innings, in a headline and a few lines. */
export function SummaryBox({
  summary,
  title = summary.headline,
  colour,
}: {
  summary: NonNullable<InningsCard["summary"]>;
  title?: string;
  colour?: string;
}) {
  return (
    <section className="summary" aria-label={`Summary: ${title}`} style={colour ? inKit(colour) : undefined}>
      <h2>{title}</h2>
      <ul>
        {summary.highlights.map((h) => (
          <li key={h}>{h}</li>
        ))}
      </ul>
      <p className="hint">
        {summary.source === "ai"
          ? "Written by AI from the scorecard, and checked against it."
          : "Written from the scorecard."}
      </p>
    </section>
  );
}
