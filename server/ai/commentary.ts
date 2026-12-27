import { where } from "../../shared/auto-commentary.ts";
import type { Ball } from "../../shared/types.ts";
import type { Db } from "../core/db.ts";
import { reason } from "../core/errors.ts";
import { toBall } from "../fan/matches.ts";
import type { Bus } from "../realtime/bus.ts";
import { namesGrounded, numbersGrounded } from "./guard.ts";
import type { Llm, Reply } from "./llm.ts";
import { answersToday, rejected } from "./meter.ts";

const SYSTEM = `You are a warm, quick-witted Indian cricket commentator writing for a live feed.
You get a JSON list of balls. Write exactly one line for each, at most 22 words.
Sound like a person calling the game, not a report. Pick the one or two details that matter and leave out the rest.
The score is shown beside your line, so mention it only when it says something.
Use only the facts given for that ball. Never mention a number, name, record, crowd or weather that is not in its facts.
Say where the ball went only if "went" does, and in those words. Write every number in digits.
Call players by name or "the batter", "the bowler". Never he, she, his or her.
Do not claim a boundary or wicket unless "event" says so. Vary your openings. No hashtags, no emoji.
Reply as JSON: {"lines":[{"seq":number,"text":string}]}`;

/** Only what the model may talk about. Anything left out cannot be quoted. */
export function factsFor(b: Ball) {
  const event = b.isWicket
    ? `wicket (${b.wicketKind})`
    : b.extraType
      ? { wide: "wide", noball: "no-ball", bye: "bye", legbye: "leg bye" }[b.extraType]
      : b.runsBat === 4
        ? "four"
        : b.runsBat === 6
          ? "six"
          : b.runs === 0
            ? "dot ball"
            : `${b.runs} run${b.runs > 1 ? "s" : ""}`;
  const milestone = [100, 50].find((n) => b.batter.runs >= n && b.batter.runs - b.runsBat < n);
  return {
    seq: b.seq,
    event,
    batter: b.batter.name,
    bowler: b.bowler.name,
    fielder: b.fielder ?? undefined,
    ...(b.out && b.out.id !== b.batter.id ? { batterOut: b.out.name } : {}),
    delivery: b.length ?? undefined,
    speedKph: b.speed ?? undefined,
    freeHit: b.freeHit || undefined,
    runs: b.runs,
    went: (b.runsBat && where(b.shot.angle).trim()) || undefined,
    batterNow: `${b.batter.runs} off ${b.batter.balls}`,
    milestone: milestone && `${milestone} up for ${b.batter.name}`,
    ...(b.runsBat === 6 && b.shot.distance ? { sixDistanceMetres: b.shot.distance } : {}),
    teamScore: `${b.score.runs}/${b.score.wickets}`,
  };
}

const PLACES =
  /\b(covers?|(?<!this )point|mid-?wicket|mid-?on|mid-?off|square leg|fine leg|third man|long-?on|long-?off|gully|down the ground)\b/g;
/** One spelling for each place: "mid-off" and "midoff", "cover" and "covers". */
const place = (words: string) => words.replace(/-/g, "").replace(/covers/g, "cover");
/** How a batter got out, and the words that claim it. */
const WAYS_OUT: [RegExp, string][] = [
  [/\bcaught\b/, "caught"],
  [/\bstumped\b/, "stumped"],
  [/\b(lbw|leg before)\b/, "lbw"],
  [/\brun out\b/, "run out"],
  [/\bbowled (him|her|them)\b/, "bowled"],
];

/** The gate every AI line passes. A line that fails is dropped and the instant line stays. */
export function acceptable(text: unknown, b: Ball, roster: string[]): text is string {
  if (typeof text !== "string" || text.length < 8 || text.length > 200) return false;
  const { seq: _, ...facts } = factsFor(b);
  if (!numbersGrounded(text, facts)) return false;
  if (!namesGrounded(text, roster, [b.batter.name, b.bowler.name, b.fielder ?? "", b.out?.name ?? ""])) return false;
  const t = text.toLowerCase();
  if (/\b(six|sixer|maximum)\b/.test(t) && b.runsBat !== 6) return false;
  if (/\b(four|boundary)\b/.test(t) && b.runsBat !== 4 && b.runsBat !== 6) return false;
  if (/\b(wicket|dismissed|departs|out!)/.test(t) && !b.isWicket) return false;
  if (WAYS_OUT.some(([words, kind]) => words.test(t) && b.wicketKind !== kind)) return false;
  if (/\bno-?ball\b/.test(t) && b.extraType !== "noball") return false;
  return (t.match(PLACES) ?? []).every((p) => place(facts.went ?? "").includes(place(p)));
}

const SECOND = 1000;
/** Enough of the match to fill the screen of somebody who has just arrived. */
const LOOK_BACK = 120;
/** A free key allows a number of calls a day. Set AI_DAILY_CALLS higher for a paid one. */
export const dailyCalls = () => Number(process.env.AI_DAILY_CALLS) || 1000;

interface Desk {
  timer?: NodeJS.Timeout;
  due: number;
  busy: boolean;
  /** Somebody asked for a call while one was running. */
  again: boolean;
  /** Calls since the last ball that left something unwritten. */
  misses: number;
}

/**
 * Writes the AI lines, always after the ball itself has gone out, so a slow model can't hold up the
 * match. Balls wait a few seconds and share one call. Whatever a call didn't manage, because the models
 * were busy or a line failed the check, goes into the next one, so no ball is left without its line.
 */
export class Commentator {
  private desks = new Map<string, Desk>();
  private used = { calls: 0, at: 0 };
  constructor(
    private db: Db,
    private bus: Bus,
    private llm: Llm,
    private everyMs = Number(process.env.COMMENTARY_BATCH_MS) || 6 * SECOND,
  ) {}

  /** Somebody opened a match that nobody was watching. Nothing was written while they were away. */
  onWatch(matchId: string) {
    this.soon(matchId, 0);
  }
  onBall(ball: Ball) {
    this.desk(ball.matchId).misses = 0;
    this.soon(ball.matchId, this.wait(ball.isWicket || ball.runsBat === 6));
  }

  /**
   * A wicket or a six gets its line at once. Other balls wait for company, and the more of today's calls
   * are used, the longer they wait: 6 seconds in the morning, 30 when a free key is nearly out.
   */
  private wait(big: boolean) {
    const used = this.used.calls / dailyCalls();
    return big && used < 0.5 ? 300 : Math.min(this.everyMs * (1 + 4 * used), 60 * SECOND);
  }

  private desk(matchId: string) {
    let d = this.desks.get(matchId);
    if (!d) this.desks.set(matchId, (d = { due: Infinity, busy: false, again: false, misses: 0 }));
    return d;
  }
  /** Plans the next call. An earlier time wins over a later one. */
  private soon(matchId: string, ms: number) {
    const d = this.desk(matchId);
    const due = Date.now() + ms;
    if (due >= d.due) return;
    clearTimeout(d.timer);
    d.due = due;
    d.timer = setTimeout(() => {
      d.due = Infinity;
      if (d.busy) d.again = true;
      else void this.flush(matchId);
    }, ms);
    d.timer.unref();
  }

  /** Takes the newest balls without a line. Skipping locked rows means two servers never write for the same ball. */
  private async claim(matchId: string) {
    const rows = await this.db.query(
      `update krikbuzz.balls b set commentary_claimed_at = clock_timestamp()
      where match_id = $1 and seq in (
        select seq from krikbuzz.balls where match_id = $1 and commentary is null and kind = 'ball' and not undone
          and seq > (select last_seq - $2 from krikbuzz.matches where id = $1)
          and (commentary_claimed_at is null or commentary_claimed_at < clock_timestamp() - interval '25 seconds')
        order by seq desc limit 16 for update skip locked)
      returning krikbuzz.ball_json(b) as b`,
      [matchId, LOOK_BACK],
    );
    return new Map(rows.map((r) => toBall(r.b)).map((b) => [b.seq, b] as const));
  }

  /** Puts balls back for the next call. After a session's last ball no other ball will bring one, so it asks itself. */
  private async leave(matchId: string, seqs: number[]) {
    await this.db.query(
      `update krikbuzz.balls set commentary_claimed_at = null
      where match_id = $1 and seq = any($2::bigint[]) and commentary is null`,
      [matchId, seqs],
    );
    const d = this.desk(matchId);
    if (++d.misses < 6) this.soon(matchId, this.wait(false) * d.misses);
  }

  async flush(matchId: string): Promise<number> {
    const d = this.desk(matchId);
    if (d.busy) return 0;
    d.busy = true;
    try {
      const balls = await this.claim(matchId);
      if (!balls.size) return 0;
      const roster = (
        await this.db.query(
          `select p.name from krikbuzz.players p where p.team_id in
        (select unnest(array[i.batting_team, i.bowling_team]) from krikbuzz.innings i
          join krikbuzz.matches m on m.id = i.match_id and m.fixture = i.fixture where m.id = $1)`,
          [matchId],
        )
      ).map((r) => r.name as string);
      const reply = await this.llm({
        feature: "commentary",
        lane: "later",
        system: SYSTEM,
        user: JSON.stringify([...balls.values()].map(factsFor)),
        maxTokens: 1800,
        timeoutMs: 12 * SECOND,
      });
      const lines: Reply[] = Array.isArray(reply?.lines) ? reply.lines : [];
      const items = lines.flatMap((l) => {
        const ball = balls.get(Number(l?.seq));
        return ball && acceptable(l.text, ball, roster) ? [{ seq: ball.seq, text: l.text.trim() as string }] : [];
      });
      if (lines.length > items.length) await rejected(this.db, "commentary", lines.length - items.length);
      if (items.length) {
        await this.db.query(
          `update krikbuzz.balls b set commentary = v.text
          from unnest($2::bigint[], $3::text[]) as v (seq, text)
          where b.match_id = $1 and b.seq = v.seq and b.commentary is null`,
          [matchId, items.map((i) => i.seq), items.map((i) => i.text)],
        );
        await this.bus.publish({ k: "commentary", m: matchId, items });
        for (const i of items) balls.delete(i.seq);
      }
      if (balls.size) await this.leave(matchId, [...balls.keys()]);
      else d.misses = 0;
      return items.length;
    } catch (err) {
      console.error("commentary skipped:", reason(err));
      return 0;
    } finally {
      d.busy = false;
      if (d.again) this.soon(matchId, 300);
      d.again = false;
      if (Date.now() - this.used.at > 60 * SECOND)
        this.used = { calls: await answersToday(this.db, "commentary").catch(() => this.used.calls), at: Date.now() };
    }
  }
}
