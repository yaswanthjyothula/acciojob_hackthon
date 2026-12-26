export type Bucket = "0-5" | "6-10" | "11+";
export const BUCKETS: readonly Bucket[] = ["0-5", "6-10", "11+"];

export interface Score {
  runs: number;
  wickets: number;
  legalBalls: number;
  overs: string;
  runRate: number;
  target: number | null;
}

export interface Ball {
  type: "ball";
  seq: number;
  matchId: string;
  fixture: number;
  innings: number;
  /** 1-based number of the over this ball belongs to. */
  over: number;
  /** Legal balls bowled in the over once this one is counted. */
  ball: number;
  overText: string;
  legal: boolean;
  batter: { id: string; name: string; runs: number; balls: number };
  nonStriker: { id: string; name: string };
  bowler: { id: string; name: string; wickets: number; runs: number };
  runs: number;
  runsBat: number;
  extras: number;
  extraType: "wide" | "noball" | "bye" | "legbye" | null;
  isWicket: boolean;
  wicketKind: string | null;
  fielder: string | null;
  score: Score;
  batting: string;
  bowling: string;
  speed: number;
  length: string;
  shot: { angle: number; distance: number };
  overDone: boolean;
  inningsDone: boolean;
  commentary: string;
  commentarySource: "ai" | "auto";
  bowledAt: string;
}

export interface Team { id: string; name: string; short: string; colour: string }
export interface BatterRow {
  id: string; name: string; runs: number; balls: number; fours: number; sixes: number;
  strikeRate: number; out: string | null;
}
export interface BowlerRow {
  id: string; name: string; overs: string; legalBalls: number; runs: number; wickets: number;
  wides: number; noBalls: number; economy: number;
}
export interface Summary { headline: string; highlights: string[]; source: "ai" | "auto" }
export interface InningsCard {
  innings: number; batting: Team; bowling: Team; score: Score; extras: number; done: boolean;
  batters: BatterRow[]; bowlers: BowlerRow[]; yetToBat: string[]; summary: Summary | null;
}
export interface NextOver { innings: number; over: number }
export interface MatchInfo {
  id: string; title: string; status: "live"; fixture: number; seq: number; overs: number;
  innings: number; batting: Team; bowling: Team; score: Score; result: string | null;
  nextOver: NextOver | null; ballIntervalMs: number;
}
export interface Snapshot { match: MatchInfo; innings: InningsCard[]; balls: Ball[]; savedAt: string }
export interface ChatMessage { id: number; userId: string; name: string; text: string; at: string }
export interface LeaderRow { rank: number; userId: string; name: string; points: number; predictions: number; exact: number }
export interface Prediction {
  innings: number; over: number; bucket: Bucket; status: "open" | "scored" | "void";
  actualRuns: number | null; points: number; fixture: number;
}
export interface User { id: string; email: string; name: string; role: "fan" | "admin" }

/** Everything the server can push down the WebSocket. */
export type ServerEvent =
  | Ball
  | { type: "hello"; matchId: string; seq: number; replaying: number }
  | { type: "live"; seq: number }
  | { type: "commentary"; items: { seq: number; text: string }[] }
  | { type: "chat"; message: ChatMessage }
  | { type: "over"; fixture: number; innings: number; over: number; runs: number; bucket: Bucket }
  | { type: "innings"; fixture: number; innings: number; result: string | null }
  | { type: "summary"; fixture: number; innings: number; summary: Summary }
  | { type: "presence"; fans: number }
  | { type: "pong" };
