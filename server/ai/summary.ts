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

/**
 * Three highlights picked by code. They are what a fan sees until the model has written better ones, the facts
 * the model gets, and the fallback if it fails. An innings that nobody batted or bowled in has none.
 */
export function plainSummary(card: Omit<InningsCard, "summary">, result: string | null): Summary | null {
  const bat = [...card.batters].sort((a, b) => b.runs - a.runs)[0];
  const bowl = [...card.bowlers].sort((a, b) => b.wickets - a.wickets || a.runs - b.runs)[0];
  if (!bat || !bowl) return null;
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
  if (!plain) return null;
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
  const known = roster.filter((name) => facts.includes(name));
  const [headline, ...highlights] = lines.filter(
    (line): line is string =>
      typeof line === "string" &&
      line.length > 5 &&
      line.length < 200 &&
      numbersGrounded(line.replace(/\bhighlights?\b/g, ""), facts) &&
      namesGrounded(line, roster, known),
  );
  // One line that fails the check spoils the set, and then the words written by code stay.
  const good = lines.length === 4 && headline && highlights.length === 3;
  if (reply && !good) await rejected(db, "summary", 1);
  const summary: Summary = good ? { headline, highlights, source: "ai" } : plain;
  await db.query(
    `update krikbuzz.summaries set headline = $4, highlights = $5::jsonb, source = $6
    where match_id = $1 and fixture = $2 and innings = $3`,
    [matchId, fixture, innings, summary.headline, JSON.stringify(summary.highlights), summary.source],
  );
  await bus.publish({ k: "summary", m: matchId, fixture, innings, summary });
  return summary;
}

/** An innings that ended while nobody was watching gets its words when the next fan arrives. */
export async function summariseMissed(db: Db, matches: Matches, bus: Bus, llm: Llm, matchId: string) {
  const missed = await db.query(
    `select s.fixture, s.innings from krikbuzz.summaries s
    join krikbuzz.matches m on m.id = s.match_id and m.fixture = s.fixture
    join krikbuzz.innings i on i.match_id = s.match_id and i.fixture = s.fixture and i.innings = s.innings
    where s.match_id = $1 and s.headline is null and i.done order by s.innings`,
    [matchId],
  );
  for (const s of missed) await summarise(db, matches, bus, llm, matchId, s.fixture, s.innings);
  return missed.length;
}
