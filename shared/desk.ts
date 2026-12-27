import { oversText, runRate } from "./cricket.ts";
import type { Ball, SquadPlayer, Team } from "./types.ts";

/**
 * The scoring desk's copy of the cricket rules. The database has the last word; this one
 * lets the desk answer a key press at once and keep scoring with no signal at all.
 * tests/integration/desk-parity.test.ts plays thousands of random balls through both and
 * fails if they ever disagree.
 */
export type WicketKind = "caught" | "bowled" | "lbw" | "run out" | "stumped" | "hit wicket";
export const WICKETS: readonly WicketKind[] = ["caught", "bowled", "lbw", "run out", "stumped", "hit wicket"];

export interface Outcome {
  bat?: number;
  extra?: "wide" | "noball" | "bye" | "legbye";
  extras?: number;
  wicket?: WicketKind;
  out?: "striker" | "non_striker";
  fielder?: string;
  nextBatter?: string;
  bowler?: string;
  length?: string;
  speed?: number;
  angle?: number;
  distance?: number;
  commentary?: string;
}

/** One press at the desk. `after` is the last seq the scorer had seen. */
export type Action = { id: string; after: number } & (
  | { kind: "ball"; ball: Outcome }
  | { kind: "undo" }
  | { kind: "swap" }
  | { kind: "close" }
  | { kind: "reopen" }
  | { kind: "abandon" }
  | { kind: "bowler"; player: string }
  | { kind: "batter"; out: string; in: string; mistake?: boolean }
  | { kind: "toss"; winner: string; choice: "bat" | "bowl" }
  | { kind: "start"; striker: string; nonStriker: string; bowler: string }
  | { kind: "revise"; overs: number; target?: number | null }
);

export interface DeskBatter {
  id: string;
  runs: number;
  balls: number;
  fours: number;
  sixes: number;
  out: string | null;
  outKind: string | null;
}

export interface DeskBowler {
  id: string;
  legalBalls: number;
  runs: number;
  wickets: number;
  wides: number;
  noBalls: number;
  maidens: number;
}

export type Phase = "scheduled" | "live" | "innings_over" | "match_over" | "finished";
export type DeskBall = Omit<Ball, "commentary" | "commentarySource"> & {
  aiCommentary: string | null;
  commentaryBy: "ai" | "scorer";
};

export interface Desk {
  id: string;
  title: string;
  venue: string;
  mode: "auto" | "manual";
  practice: boolean;
  startsAt: string | null;
  archived: boolean;
  overs: number;
  bowlerLimit: number;
  revised: boolean;
  phase: Phase;
  seq: number;
  result: string | null;
  canReopen: boolean;
  home: string;
  away: string;
  toss: { winner: string; choice: "bat" | "bowl" } | null;
  innings: number;
  batting: string | null;
  bowling: string | null;
  striker: string | null;
  nonStriker: string | null;
  bowler: string | null;
  lastBowler: string | null;
  freeHit: boolean;
  over: { no: number; legal: number; runs: number; open: boolean };
  score: { runs: number; wickets: number; legalBalls: number; extras: number; target: number | null };
  /** The first innings, once it is over. */
  first: { team: string; runs: number; wickets: number; legalBalls: number } | null;
  teams: Record<string, Team>;
  squads: Record<string, SquadPlayer[]>;
  batters: DeskBatter[];
  bowlers: DeskBowler[];
  /** The latest balls of this innings, oldest first, with undone ones left out. A reply to a press carries only the last 12. */
  balls: DeskBall[];
}

/** Something the laws of cricket, or the state of the match, don't allow. */
export class Refused extends Error {}
function no(message: string): never {
  throw new Refused(message);
}

export const playerOf = (d: Desk, id: string | null | undefined) =>
  id
    ? Object.values(d.squads)
        .flat()
        .find((p) => p.id === id)
    : undefined;
const nameOf = (d: Desk, id: string | null | undefined) => playerOf(d, id)?.name ?? "";
export const side = (d: Desk, team: string | null) => (team ? (d.squads[team] ?? []) : []);

/** Batters who may walk in: not batted yet, or went off hurt. */
export const canComeIn = (d: Desk) =>
  side(d, d.batting).filter((p) => {
    const b = d.batters.find((x) => x.id === p.id);
    return !b || b.outKind === "retired hurt";
  });

/** Why this player can't bowl the next over, or null if they can. */
export function cannotBowl(d: Desk, id: string): string | null {
  if (id === d.lastBowler) return "Bowled the last over";
  const f = d.bowlers.find((b) => b.id === id);
  if (f && f.legalBalls >= d.bowlerLimit * 6) return `All ${d.bowlerLimit} overs bowled`;
  return null;
}

/** What an outcome costs the bowler. Byes, even off a no-ball, are not theirs. */
export const conceded = (runsBat: number, extra: string | null | undefined, extras: number) =>
  runsBat + (extra === "wide" ? extras : extra === "noball" ? 1 : 0);

export function outText(kind: string, bowler: string, fielder: string | null, sameMan = false) {
  switch (kind) {
    case "caught":
      return sameMan ? `c & b ${bowler}` : `c ${fielder} b ${bowler}`;
    case "stumped":
      return `st ${fielder} b ${bowler}`;
    case "run out":
      return `run out (${fielder})`;
    case "lbw":
      return `lbw b ${bowler}`;
    case "hit wicket":
      return `hit wicket b ${bowler}`;
    default:
      return `b ${bowler}`;
  }
}

// The steps of one ball. check_ball, open_over, next_batter, send_in, close_over and end_innings are the same steps in
// db/migrations/003_scoring.sql, where record_ball does what play does here.

const isLegal = (extra: Outcome["extra"]) => extra !== "wide" && extra !== "noball";

/** Refuses an outcome that can't happen in cricket. */
function checkBall({ bat = 0, extras = 0, extra, wicket }: Outcome, freeHit: boolean) {
  if (bat < 0 || bat > 6 || extras < 0 || extras > 7) no("Those runs aren't possible off one ball.");
  if (!extra !== !extras) no("Choose what kind of extra it was.");
  if (extra && extra !== "noball" && bat > 0) no("Runs off the bat can't be added to a wide or byes.");
  if (!wicket || wicket === "run out") return;
  if (freeHit) no("It's a free hit. The only way out is a run out.");
  if (extra === "noball") no("Off a no-ball, the only way out is a run out.");
  if (extra === "wide" && wicket !== "stumped" && wicket !== "hit wicket")
    no("Off a wide, a batter can only be run out, stumped or hit wicket.");
  if (bat > 0) no("Runs only count with a run out.");
}

/** Starts the next over with this bowler. */
function openOver(d: Desk, id: string | null): Desk {
  if (!id || id === d.lastBowler) no("Choose who bowls this over. Nobody can bowl two in a row.");
  if (!side(d, d.bowling).some((p) => p.id === id)) no("That bowler isn't in the fielding side.");
  if (cannotBowl(d, id)) no("That bowler has bowled every over allowed.");
  const fresh = { id, legalBalls: 0, runs: 0, wickets: 0, wides: 0, noBalls: 0, maidens: 0 };
  return {
    ...d,
    bowler: id,
    bowlers: d.bowlers.some((b) => b.id === id) ? d.bowlers : [...d.bowlers, fresh],
    over: { no: d.over.no + 1, legal: 0, runs: 0, open: true },
  };
}

/** The batter asked for, if they may come in. With nobody asked for, the next in the order, or null when all are out. */
function nextBatter(d: Desk, asked?: string): string | null {
  if (!asked) return side(d, d.batting).find((p) => !d.batters.some((b) => b.id === p.id))?.id ?? null;
  return canComeIn(d).some((p) => p.id === asked) ? asked : no("Choose a batter who hasn't been in yet.");
}

interface Wicket {
  kind: WicketKind;
  gone: string;
  fielder: string | null;
  /** Who comes in. Null means the side is all out. */
  next: string | null;
}

function wicketOf(d: Desk, o: Outcome): Wicket | null {
  if (!o.wicket) return null;
  let fielder: string | null = null;
  if (o.wicket === "caught" || o.wicket === "stumped" || o.wicket === "run out")
    fielder = side(d, d.bowling).find((p) => p.id === o.fielder)?.name ?? no("Choose the fielder.");
  const gone = o.wicket === "run out" && o.out === "non_striker" ? d.nonStriker! : d.striker!;
  return { kind: o.wicket, gone, fielder, next: nextBatter(d, o.nextBatter) };
}

/** Adds the ball to the scorecard: the batter's line, the bowler's, the innings and the over. */
function addToCard(d: Desk, o: Outcome, wicket: Wicket | null): Desk {
  const { bat = 0, extras = 0, extra } = o;
  const legal = Number(isLegal(extra));
  const batters = d.batters.map((b) => {
    const line = { ...b };
    if (b.id === d.striker) {
      line.runs += bat;
      line.balls += Number(extra !== "wide");
      line.fours += Number(bat === 4);
      line.sixes += Number(bat === 6);
    }
    if (b.id === wicket?.gone) {
      line.outKind = wicket.kind;
      line.out = outText(wicket.kind, nameOf(d, d.bowler), wicket.fielder, o.fielder === d.bowler);
    }
    return line;
  });
  const bowlers = d.bowlers.map((b) => {
    if (b.id !== d.bowler) return b;
    return {
      ...b,
      legalBalls: b.legalBalls + legal,
      runs: b.runs + conceded(bat, extra, extras),
      wickets: b.wickets + Number(!!wicket && wicket.kind !== "run out"),
      wides: b.wides + Number(extra === "wide"),
      noBalls: b.noBalls + Number(extra === "noball"),
    };
  });
  const score = {
    ...d.score,
    runs: d.score.runs + bat + extras,
    extras: d.score.extras + extras,
    wickets: d.score.wickets + Number(!!wicket),
    legalBalls: d.score.legalBalls + legal,
  };
  const over = { ...d.over, legal: d.over.legal + legal, runs: d.over.runs + bat + extras };
  return { ...d, seq: d.seq + 1, batters, bowlers, score, over };
}

/** The ball as the log shows it, written from a desk that already has its runs. */
function describeBall(d: Desk, o: Outcome, wicket: Wicket | null, inningsDone: boolean): DeskBall {
  const { bat = 0, extras = 0, extra = null } = o;
  const { runs, wickets, legalBalls, target } = d.score;
  const facing = d.batters.find((b) => b.id === d.striker)!;
  const bowling = d.bowlers.find((b) => b.id === d.bowler)!;
  return {
    type: "ball",
    seq: d.seq,
    matchId: d.id,
    fixture: 1,
    innings: d.innings,
    over: d.over.no,
    ball: d.over.legal,
    overText: `${d.over.no - 1}.${d.over.legal}`,
    legal: isLegal(o.extra),
    batter: { id: facing.id, name: nameOf(d, facing.id), runs: facing.runs, balls: facing.balls },
    nonStriker: { id: d.nonStriker!, name: nameOf(d, d.nonStriker) },
    bowler: { id: bowling.id, name: nameOf(d, bowling.id), wickets: bowling.wickets, runs: bowling.runs },
    runs: bat + extras,
    runsBat: bat,
    extras,
    extraType: extra,
    isWicket: !!wicket,
    wicketKind: wicket?.kind ?? null,
    fielder: wicket?.fielder ?? null,
    freeHit: d.freeHit,
    out: wicket && { id: wicket.gone, name: nameOf(d, wicket.gone) },
    score: { runs, wickets, legalBalls, overs: oversText(legalBalls), runRate: runRate(runs, legalBalls), target },
    batting: d.teams[d.batting!]?.short ?? "",
    bowling: d.teams[d.bowling!]?.short ?? "",
    speed: o.speed ?? null,
    length: o.length ?? null,
    shot: { angle: o.angle ?? null, distance: o.distance ?? null },
    overDone: d.over.legal === 6 || inningsDone,
    inningsDone,
    aiCommentary: o.commentary ?? null,
    commentaryBy: o.commentary ? "scorer" : "ai",
    bowledAt: new Date().toISOString(),
  };
}

/** Puts a batter on the scorecard, or back on it if they had gone off hurt. */
const sendIn = (batters: DeskBatter[], id: string): DeskBatter[] =>
  batters.some((b) => b.id === id)
    ? batters.map((b) => (b.id === id ? { ...b, out: null, outKind: null } : b))
    : [...batters, { id, runs: 0, balls: 0, fours: 0, sixes: 0, out: null, outKind: null }];

/** Ends the over. A maiden is six balls with nothing off the bat, and no wides or no-balls. */
function closeOver(d: Desk): Desk {
  const maiden = d.over.legal === 6 && d.balls.every((b) => b.over !== d.over.no || (b.legal && !b.runsBat));
  const bowlers = d.bowlers.map((b) => (maiden && b.id === d.bowler ? { ...b, maidens: b.maidens + 1 } : b));
  return { ...d, bowlers, over: { ...d.over, open: false }, bowler: null, lastBowler: d.bowler };
}

/** Ends the innings, and writes the result if it was the second. */
function endInnings(d: Desk): Desk {
  const { runs, wickets, legalBalls } = d.score;
  return d.innings === 1
    ? { ...d, phase: "innings_over", first: { team: d.batting!, runs, wickets, legalBalls } }
    : { ...d, phase: "finished", result: resultText(d) };
}

/** Scores one ball and returns the new state of the desk. Throws Refused, and changes nothing, if it isn't allowed. */
export function play(before: Desk, o: Outcome): Desk {
  if (before.phase !== "live") no("Start the innings before scoring a ball.");
  checkBall(o, before.freeHit);
  let d = before.over.open ? before : openOver(before, o.bowler ?? before.bowler);
  const wicket = wicketOf(d, o);
  d = addToCard(d, o, wicket);
  const { score } = d;
  const overDone = d.over.legal === 6;
  // Over when nobody is left to come in, the overs are done, or the target is reached.
  const inningsDone =
    (!!wicket && !wicket.next) ||
    score.legalBalls >= d.overs * 6 ||
    (score.target !== null && score.runs >= score.target);
  const ball = describeBall(d, o, wicket, inningsDone);

  let { batters, striker, nonStriker } = d;
  if (wicket?.next && !inningsDone) {
    batters = sendIn(batters, wicket.next);
    if (wicket.gone === striker) striker = wicket.next;
    else nonStriker = wicket.next;
  }
  const ran = ball.legal ? ball.runs : ball.runs - 1; // the first run of a wide or a no-ball is the penalty
  if ((ran % 2 === 1) !== overDone) [striker, nonStriker] = [nonStriker, striker]; // an odd run and changing ends cancel out

  const freeHit = o.extra === "noball" || (d.freeHit && o.extra === "wide");
  d = { ...d, batters, striker, nonStriker, freeHit, balls: [...d.balls, ball], canReopen: false, result: null };
  if (overDone || inningsDone) d = closeOver(d);
  return inningsDone ? endInnings(d) : d;
}

function resultText(d: Desk) {
  const { target, runs, wickets } = d.score;
  const margin = target! - 1 - runs;
  const s = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;
  const text =
    runs >= target!
      ? `${d.teams[d.batting!]!.name} won by ${s(side(d, d.batting).length - 1 - wickets, "wicket")}`
      : margin === 0
        ? "Match tied"
        : `${d.teams[d.bowling!]!.name} won by ${s(margin, "run")}`;
  return text + (d.revised ? " (revised target)" : "");
}

/** Shows a press on the desk before the server has confirmed it. Null means it has to wait for the server. */
export function preview(d: Desk, a: Action): Desk | null {
  switch (a.kind) {
    case "ball":
      return play(d, a.ball);
    case "bowler": {
      if (d.phase !== "live" || d.over.open) no("You can change the bowler when the over ends.");
      const why = cannotBowl(d, a.player);
      return why ? no(why) : { ...d, bowler: a.player };
    }
    case "swap":
      return d.phase === "live"
        ? { ...d, striker: d.nonStriker, nonStriker: d.striker }
        : no("Nobody is batting right now.");
    default:
      return null;
  }
}

/** Puts a reply's few recent balls after the older ones this desk already had. */
export function withHistory(old: Desk, now: Desk): Desk {
  const first = now.balls[0]?.seq;
  if (first === undefined || old.innings !== now.innings) return now;
  return { ...now, balls: [...old.balls.filter((b) => b.seq < first && b.innings === now.innings), ...now.balls] };
}

/** How far a press moves the match's sequence number. */
export const steps = (kind: Action["kind"]) => Number(kind === "ball" || kind === "undo");
