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
const no = (message: string): never => {
  throw new Refused(message);
};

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

/** Scores one ball and returns the new state of the desk. Throws Refused, and changes nothing, if it isn't allowed. */
export function play(d: Desk, o: Outcome): Desk {
  if (d.phase !== "live") no("Start the innings before scoring a ball.");
  const bat = o.bat ?? 0;
  const ext = o.extras ?? 0;
  const extra = o.extra ?? null;
  const kind = o.wicket ?? null;
  if (bat < 0 || bat > 6 || ext < 0 || ext > 7) no("Those runs aren't possible off one ball.");
  if ((!extra && ext > 0) || (extra && ext < 1)) no("Choose what kind of extra it was.");
  if (extra && extra !== "noball" && bat > 0) no("Runs off the bat can't be added to a wide or byes.");
  if (kind) {
    if (d.freeHit && kind !== "run out") no("It's a free hit. The only way out is a run out.");
    if (extra === "noball" && kind !== "run out") no("Off a no-ball, the only way out is a run out.");
    if (extra === "wide" && !["run out", "stumped", "hit wicket"].includes(kind))
      no("Off a wide, a batter can only be run out, stumped or hit wicket.");
    if (kind !== "run out" && bat > 0) no("Runs only count with a run out.");
  }

  let over = { ...d.over };
  let bowlerId = d.bowler;
  let bowlers = d.bowlers;
  if (!over.open) {
    bowlerId = o.bowler ?? bowlerId;
    if (!bowlerId || bowlerId === d.lastBowler) no("Choose who bowls this over. Nobody can bowl two in a row.");
    if (!side(d, d.bowling).some((p) => p.id === bowlerId)) no("That bowler isn't in the fielding side.");
    if (cannotBowl(d, bowlerId!)) no("That bowler has bowled every over allowed.");
    over = { no: over.no + 1, legal: 0, runs: 0, open: true };
    if (!bowlers.some((b) => b.id === bowlerId))
      bowlers = [...bowlers, { id: bowlerId!, legalBalls: 0, runs: 0, wickets: 0, wides: 0, noBalls: 0, maidens: 0 }];
  }

  const striker = d.striker!;
  const nonStriker = d.nonStriker!;
  const bowlerName = nameOf(d, bowlerId);
  let gone: string | null = null;
  let fielder: string | null = null;
  let next: string | null = null;
  if (kind) {
    gone = kind === "run out" && o.out === "non_striker" ? nonStriker : striker;
    if (["caught", "stumped", "run out"].includes(kind)) {
      fielder = side(d, d.bowling).find((p) => p.id === o.fielder)?.name ?? null;
      if (!fielder) no("Choose the fielder.");
    }
    if (o.nextBatter) {
      if (!canComeIn(d).some((p) => p.id === o.nextBatter)) no("Choose a batter who hasn't been in yet.");
      next = o.nextBatter;
    } else next = side(d, d.batting).find((p) => !d.batters.some((b) => b.id === p.id))?.id ?? null;
  }

  const legal = !extra || extra === "bye" || extra === "legbye";
  const ran = bat + (extra === "wide" || extra === "noball" ? ext - 1 : ext);
  let batters = d.batters.map((b) => {
    let n = b;
    if (b.id === striker)
      n = {
        ...n,
        runs: n.runs + bat,
        balls: n.balls + Number(extra !== "wide"),
        fours: n.fours + Number(bat === 4),
        sixes: n.sixes + Number(bat === 6),
      };
    if (b.id === gone) n = { ...n, outKind: kind, out: outText(kind!, bowlerName, fielder, o.fielder === bowlerId) };
    return n;
  });
  bowlers = bowlers.map((b) =>
    b.id !== bowlerId
      ? b
      : {
          ...b,
          legalBalls: b.legalBalls + Number(legal),
          runs: b.runs + conceded(bat, extra, ext),
          wickets: b.wickets + Number(!!kind && kind !== "run out"),
          wides: b.wides + Number(extra === "wide"),
          noBalls: b.noBalls + Number(extra === "noball"),
        },
  );
  const score = {
    ...d.score,
    runs: d.score.runs + bat + ext,
    extras: d.score.extras + ext,
    wickets: d.score.wickets + Number(!!kind),
    legalBalls: d.score.legalBalls + Number(legal),
  };
  over = { ...over, legal: over.legal + Number(legal), runs: over.runs + bat + ext };
  const overDone = over.legal === 6;
  const inningsDone =
    (!!kind && !next) || score.legalBalls >= d.overs * 6 || (score.target !== null && score.runs >= score.target);

  const st = batters.find((b) => b.id === striker)!;
  const bf = bowlers.find((b) => b.id === bowlerId)!;
  const ball: DeskBall = {
    type: "ball",
    seq: d.seq + 1,
    matchId: d.id,
    fixture: 1,
    innings: d.innings,
    over: over.no,
    ball: over.legal,
    overText: `${over.no - 1}.${over.legal}`,
    legal,
    batter: { id: striker, name: nameOf(d, striker), runs: st.runs, balls: st.balls },
    nonStriker: { id: nonStriker, name: nameOf(d, nonStriker) },
    bowler: { id: bowlerId!, name: bowlerName, wickets: bf.wickets, runs: bf.runs },
    runs: bat + ext,
    runsBat: bat,
    extras: ext,
    extraType: extra,
    isWicket: !!kind,
    wicketKind: kind,
    fielder,
    freeHit: d.freeHit,
    out: gone ? { id: gone, name: nameOf(d, gone) } : null,
    score: {
      runs: score.runs,
      wickets: score.wickets,
      legalBalls: score.legalBalls,
      overs: oversText(score.legalBalls),
      runRate: runRate(score.runs, score.legalBalls),
      target: score.target,
    },
    batting: d.teams[d.batting!]?.short ?? "",
    bowling: d.teams[d.bowling!]?.short ?? "",
    speed: o.speed ?? null,
    length: o.length ?? null,
    shot: { angle: o.angle ?? null, distance: o.distance ?? null },
    overDone: overDone || inningsDone,
    inningsDone,
    aiCommentary: o.commentary ?? null,
    commentaryBy: o.commentary ? "scorer" : "ai",
    bowledAt: new Date().toISOString(),
  };

  let s = striker;
  let n = nonStriker;
  if (next && !inningsDone) {
    const back = batters.find((b) => b.id === next);
    batters = back
      ? batters.map((b) => (b === back ? { ...b, out: null, outKind: null } : b))
      : [...batters, { id: next, runs: 0, balls: 0, fours: 0, sixes: 0, out: null, outKind: null }];
    if (gone === s) s = next;
    else n = next;
  }
  if ((ran % 2 === 1) !== overDone) [s, n] = [n, s]; // running an odd number and changing ends cancel out

  const balls = [...d.balls, ball];
  if (overDone) {
    const cheap = balls
      .filter((b) => b.over === over.no)
      .every((b) => !b.runsBat && b.extraType !== "wide" && b.extraType !== "noball");
    if (cheap) bowlers = bowlers.map((b) => (b.id === bowlerId ? { ...b, maidens: b.maidens + 1 } : b));
  }
  const ended = overDone || inningsDone;
  return {
    ...d,
    seq: d.seq + 1,
    score,
    batters,
    bowlers,
    balls,
    striker: s,
    nonStriker: n,
    freeHit: extra === "noball" || (d.freeHit && extra === "wide"),
    over: ended ? { ...over, open: false } : over,
    bowler: ended ? null : bowlerId,
    lastBowler: ended ? bowlerId : d.lastBowler,
    canReopen: false,
    first:
      inningsDone && d.innings === 1
        ? { team: d.batting!, runs: score.runs, wickets: score.wickets, legalBalls: score.legalBalls }
        : d.first,
    phase: !inningsDone ? "live" : d.innings === 1 ? "innings_over" : "finished",
    result: inningsDone && d.innings === 2 ? resultText({ ...d, score }) : null,
  };
}

export function resultText(d: Desk) {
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
/** Presses that can be made, and queued, with no connection. */
export const worksOffline = (kind: Action["kind"]) => kind === "ball" || kind === "bowler" || kind === "swap";
/** How far a press moves the match's sequence number. */
export const steps = (kind: Action["kind"]) => Number(kind === "ball" || kind === "undo");
