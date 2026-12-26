import type { InningsCard, Summary } from "../../shared/types.ts";
import type { Db } from "../core/db.ts";
import type { Matches } from "../fan/matches.ts";
import type { Bus } from "../realtime/bus.ts";
import { namesGrounded, numbersGrounded } from "./guard.ts";
import type { Llm } from "./llm.ts";
import { rejected } from "./meter.ts";

const SYSTEM = `You write the innings-break summary for a cricket app.
From the facts, write a headline of at most 12 words and exactly 3 highlights of at most 20 words each.
Use only the facts. Copy numbers and names exactly. Do not calculate anything.
Reply as JSON: {"headline":string,"highlights":[string,string,string]}`;

/** Three highlights picked by code. These are the facts the model gets, and the fallback if it fails. */
export function plainSummary(card: InningsCard, result: string | null): Summary {
  const bat = [...card.batters].sort((a, b) => b.runs - a.runs)[0]!;
  const bowl = [...card.bowlers].sort((a, b) => b.wickets - a.wickets || a.runs - b.runs)[0]!;
  const fours = card.batters.reduce((n, b) => n + b.fours, 0);
  const sixes = card.batters.reduce((n, b) => n + b.sixes, 0);
  return {
    headline: result ?? `${card.batting.name} finish on ${card.score.runs}/${card.score.wickets}`,
    highlights: [
      `${bat.name} top-scored with ${bat.runs} off ${bat.balls} balls.`,
      `${bowl.name} was the pick of the bowlers with ${bowl.wickets} for ${bowl.runs}.`,
      `${card.batting.name} hit ${fours} fours and ${sixes} sixes at ${card.score.runRate} an over.`,
    ],
    source: "auto",
  };
}

export async function summarise(
  db: Db,
  matches: Matches,
  bus: Bus,
  llm: Llm,
  matchId: string,
  fixture: number,
  innings: number,
) {
  // Only one instance wins this claim, so only one summary is written.
  const claimed = await db.query(
    `update krikbuzz.summaries set claimed_at = clock_timestamp()
    where match_id = $1 and fixture = $2 and innings = $3 and headline is null
      and (claimed_at is null or claimed_at < clock_timestamp() - interval '30 seconds') returning innings`,
    [matchId, fixture, innings],
  );
  if (!claimed.length) return null;
  const card = (await matches.scorecard(matchId, fixture)).find((c) => c.innings === innings);
  if (!card) return null;
  const [row] = await db.query(
    "select result from krikbuzz.innings where match_id = $1 and fixture = $2 and innings = $3",
    [matchId, fixture, innings],
  );
  const plain = plainSummary(card, row?.result ?? null);
  const facts = JSON.stringify({
    ...plain,
    team: card.batting.name,
    opponents: card.bowling.name,
    score: `${card.score.runs}/${card.score.wickets}`,
    overs: card.score.overs,
  });
  const reply = await llm({
    feature: "summary",
    lane: "later",
    system: SYSTEM,
    user: facts,
    maxTokens: 600,
    timeoutMs: 7000,
  });
  const lines: unknown[] = [reply?.headline, ...(Array.isArray(reply?.highlights) ? reply.highlights : [])];
  const roster = [...card.batters, ...card.bowlers].map((p) => p.name);
  const good =
    lines.length === 4 &&
    lines.every(
      (l) =>
        typeof l === "string" &&
        l.length > 5 &&
        l.length < 200 &&
        numbersGrounded(l.replace(/\bhighlights?\b/g, ""), facts) &&
        namesGrounded(
          l,
          roster,
          roster.filter((n) => facts.includes(n)),
        ),
    );
  if (reply && !good) await rejected(db, "summary", 1);
  const summary: Summary = good ? { headline: reply.headline, highlights: reply.highlights, source: "ai" } : plain;
  await db.query(
    `update krikbuzz.summaries set headline = $4, highlights = $5::jsonb, source = $6
    where match_id = $1 and fixture = $2 and innings = $3`,
    [matchId, fixture, innings, summary.headline, JSON.stringify(summary.highlights), summary.source],
  );
  await bus.publish({ k: "summary", m: matchId, fixture, innings, summary });
  return summary;
}
