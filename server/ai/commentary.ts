import type { Ball } from "../../shared/types.ts";
import type { Db } from "../core/db.ts";
import { toBall } from "../fan/matches.ts";
import type { Bus } from "../realtime/bus.ts";
import { namesGrounded, numbersGrounded } from "./guard.ts";
import type { Llm } from "./llm.ts";
import { rejected } from "./meter.ts";

const SYSTEM = `You are a warm, quick-witted Indian cricket commentator writing for a live feed.
You get a JSON list of balls. Write exactly one line for each, at most 22 words.
Use only the facts given for that ball. Never mention a number, name, record, crowd or weather that is not in its facts.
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
  return {
    seq: b.seq,
    event,
    batter: b.batter.name,
    bowler: b.bowler.name,
    fielder: b.fielder ?? undefined,
    ...(b.out && b.out.id !== b.batter.id ? { batterOut: b.out.name } : {}),
    delivery: b.length ?? undefined,
    speedKph: b.speed ?? undefined,
    runs: b.runs,
    batterNow: `${b.batter.runs} off ${b.batter.balls}`,
    ...(b.runsBat === 6 && b.shot.distance ? { sixDistanceMetres: b.shot.distance } : {}),
    teamScore: `${b.score.runs}/${b.score.wickets}`,
  };
}

/** The gate every AI line passes. A line that fails is dropped and the instant line stays. */
export function acceptable(text: unknown, b: Ball, roster: string[]): text is string {
  if (typeof text !== "string" || text.length < 8 || text.length > 200) return false;
  const { seq: _, ...facts } = factsFor(b);
  if (!numbersGrounded(text, facts)) return false;
  if (!namesGrounded(text, roster, [b.batter.name, b.bowler.name, b.fielder ?? "", b.out?.name ?? ""])) return false;
  const t = text.toLowerCase();
  if (/\b(six|sixer|maximum)\b/.test(t) && b.runsBat !== 6) return false;
  if (/\b(four|boundary)\b/.test(t) && b.runsBat !== 4 && b.runsBat !== 6) return false;
  if (/\b(wicket|dismissed|caught|bowled him|stumped|departs|out!)/.test(t) && !b.isWicket) return false;
  return true;
}

/**
 * Writes AI lines in small batches, after the ball has already gone out. Claiming rows
 * with SKIP LOCKED means two instances never pay for the same ball.
 */
export class Commentator {
  private timer?: NodeJS.Timeout;
  private busy = false;
  constructor(
    private db: Db,
    private bus: Bus,
    private llm: Llm,
    private everyMs = Number(process.env.COMMENTARY_BATCH_MS) || 6000,
  ) {}

  onBall(ball: Ball) {
    this.timer ??= setTimeout(
      () => {
        this.timer = undefined;
        void this.flush(ball.matchId);
      },
      ball.isWicket || ball.runsBat >= 4 ? 300 : this.everyMs,
    );
  }

  async flush(matchId: string): Promise<number> {
    if (this.busy) return 0;
    this.busy = true;
    try {
      const rows = await this.db.query(
        `
        update krikbuzz.balls b set commentary_claimed_at = clock_timestamp()
        where match_id = $1 and seq in (
          select seq from krikbuzz.balls where match_id = $1 and commentary is null and kind = 'ball' and not undone
            and seq > (select last_seq - 14 from krikbuzz.matches where id = $1)
            and (commentary_claimed_at is null or commentary_claimed_at < clock_timestamp() - interval '25 seconds')
          order by seq desc limit 10 for update skip locked)
        returning krikbuzz.ball_json(b) as b`,
        [matchId],
      );
      if (!rows.length) return 0;
      const roster = (
        await this.db.query(
          `select p.name from krikbuzz.players p where p.team_id in
        (select unnest(array[i.batting_team, i.bowling_team]) from krikbuzz.innings i join krikbuzz.matches m on m.id = i.match_id and m.fixture = i.fixture where m.id = $1)`,
          [matchId],
        )
      ).map((r) => r.name as string);
      const balls = new Map(
        rows.map((r) => {
          const b = toBall(r.b);
          return [b.seq, b] as const;
        }),
      );
      const reply = await this.llm({
        feature: "commentary",
        lane: "later",
        system: SYSTEM,
        user: JSON.stringify([...balls.values()].map(factsFor)),
        maxTokens: 1200,
        timeoutMs: 7000,
      });
      const lines: any[] = Array.isArray(reply?.lines) ? reply.lines : [];
      const items = lines.flatMap((l) => {
        const ball = balls.get(Number(l?.seq));
        return ball && acceptable(l.text, ball, roster) ? [{ seq: ball.seq, text: l.text.trim() as string }] : [];
      });
      if (lines.length > items.length) await rejected(this.db, "commentary", lines.length - items.length);
      if (!items.length) return 0;
      await this.db.query(
        `update krikbuzz.balls b set commentary = v.text
        from unnest($2::bigint[], $3::text[]) as v (seq, text) where b.match_id = $1 and b.seq = v.seq`,
        [matchId, items.map((i) => i.seq), items.map((i) => i.text)],
      );
      await this.bus.publish({ k: "commentary", m: matchId, items });
      return items.length;
    } catch (err: any) {
      console.error("commentary skipped:", err.message);
      return 0;
    } finally {
      this.busy = false;
    }
  }
}
