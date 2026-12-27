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
  /** "undo" takes back an earlier ball. It has its own seq, so nobody can miss a correction. */
  type: "ball" | "undo";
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
  /** Who is out. Not always the batter who faced: a run out can take the other one. */
  out: { id: string; name: string } | null;
  freeHit: boolean;
  /** For type "undo": the seq of the ball taken back. */
  undoes?: number;
  score: Score;
  batting: string;
  bowling: string;
  /** Null when the scorer didn't record it. Never a guess. */
  speed: number | null;
  length: string | null;
  shot: { angle: number | null; distance: number | null };
  overDone: boolean;
  inningsDone: boolean;
  commentary: string;
  commentarySource: "ai" | "auto" | "scorer";
  bowledAt: string;
}

export interface Team {
  id: string;
  name: string;
  short: string;
  colour: string;
}

export interface BatterRow {
  id: string;
  name: string;
  runs: number;
  balls: number;
  fours: number;
  sixes: number;
  strikeRate: number;
  out: string | null;
  captain?: boolean;
  keeper?: boolean;
}

export interface BowlerRow {
  id: string;
  name: string;
  overs: string;
  legalBalls: number;
  runs: number;
  wickets: number;
  wides: number;
  noBalls: number;
  maidens: number;
  economy: number;
}

export interface Extras {
  wides: number;
  noBalls: number;
  byes: number;
  legByes: number;
}

export interface Summary {
  headline: string;
  highlights: string[];
  source: "ai" | "auto";
}

export interface InningsCard {
  innings: number;
  batting: Team;
  bowling: Team;
  score: Score;
  extras: number;
  extrasBy: Extras;
  done: boolean;
  batters: BatterRow[];
  bowlers: BowlerRow[];
  yetToBat: string[];
  summary: Summary | null;
}

export interface NextOver {
  innings: number;
  over: number;
}

export type MatchStatus = "scheduled" | "live" | "break" | "finished";
export interface MatchInfo {
  id: string;
  title: string;
  venue: string;
  status: MatchStatus;
  fixture: number;
  seq: number;
  overs: number;
  /** "auto" is the simulator's endless demo. "manual" is scored by a person in Studio. */
  mode: "auto" | "manual";
  practice: boolean;
  startsAt: string | null;
  home: Team;
  away: Team;
  toss: { winner: string; choice: "bat" | "bowl" } | null;
  innings: number;
  batting: Team;
  bowling: Team;
  score: Score;
  result: string | null;
  /** The side that batted first, once the chase is on. */
  first: { team: Team; score: Score } | null;
  nextOver: NextOver | null;
  ballIntervalMs: number;
}

export interface SquadPlayer {
  id: string;
  name: string;
  role: "bat" | "wk" | "ar" | "bowl";
  style: "pace" | "spin" | null;
  captain: boolean;
  keeper: boolean;
}

export interface Snapshot {
  match: MatchInfo;
  innings: InningsCard[];
  balls: Ball[];
  /** Both sides, by team id, in batting order. */
  squads: Record<string, SquadPlayer[]>;
  savedAt: string;
}

export interface ChatMessage {
  id: number;
  userId: string;
  name: string;
  text: string;
  at: string;
}

export interface LeaderRow {
  rank: number;
  userId: string;
  name: string;
  points: number;
  predictions: number;
  exact: number;
}

export interface Prediction {
  innings: number;
  over: number;
  bucket: Bucket;
  status: "open" | "scored" | "void";
  actualRuns: number | null;
  points: number;
  fixture: number;
}

export type Role = "fan" | "admin" | "owner";
export interface User {
  id: string;
  email: string;
  name: string;
  role: Role;
  /** May open Studio: an admin, or the scorer of a match. */
  studio: boolean;
  /** One of the public test logins. Its name and password stay as published. */
  shared: boolean;
  mutedUntil: string | null;
}

/** Everything the server can push down the WebSocket. */
export type ServerEvent =
  | Ball
  | { type: "hello"; matchId: string; seq: number; replaying: number }
  | { type: "live"; seq: number }
  | { type: "commentary"; items: { seq: number; text: string }[] }
  /** Something other than a ball changed: the toss, a new bowler, rain. Fetch the match again. */
  | { type: "match" }
  /** The scorer reworded a ball or marked where it went. Its score is the same. */
  | { type: "edit"; ball: Ball }
  /** How many cheers fans sent in the last moment. */
  | { type: "cheer"; n: number }
  | { type: "chat"; message: ChatMessage }
  | { type: "chat-hidden"; id: number }
  | { type: "over"; fixture: number; innings: number; over: number; runs: number; bucket: Bucket }
  | { type: "innings"; fixture: number; innings: number; result: string | null }
  | { type: "summary"; fixture: number; innings: number; summary: Summary }
  | { type: "presence"; fans: number }
  | { type: "pong" };
