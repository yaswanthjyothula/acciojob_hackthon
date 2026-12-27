import type { Desk } from "./desk.ts";
import type { Bucket, Role, SquadPlayer, Team } from "./types.ts";

/** What Studio's screens receive. The matching queries live in server/studio. */
export interface StudioMatch {
  id: string;
  title: string;
  venue: string;
  mode: "auto" | "manual";
  practice: boolean;
  /** Who can find it: only people with the link, the same while an admin decides, or everyone. */
  listing: "link" | "asked" | "public";
  archived: boolean;
  overs: number;
  phase: Desk["phase"];
  startsAt: string | null;
  createdAt: string;
  result: string | null;
  innings: number;
  seq: number;
  home: Team | null;
  away: Team | null;
  batting: string | null;
  runs: number;
  wickets: number;
  legalBalls: number;
  target: number | null;
  createdBy: string | null;
  watching: number;
  can: { score: boolean; manage: boolean };
}
export interface Scorer {
  id: string;
  name: string;
}
export interface DeskReply {
  desk: Desk;
  can: { score: boolean; manage: boolean };
  listing: StudioMatch["listing"];
  scorers: Scorer[];
}
/** `done` lists the presses that counted. If one was refused, those after it were not tried. */
export interface ScoreReply {
  desk: Desk;
  done: string[];
  error?: string;
  code?: string;
}

export interface StudioPlayer extends SquadPlayer {
  matches: number;
}
export interface StudioTeam extends Team {
  players: StudioPlayer[];
  builtIn: boolean;
  editable: boolean;
  matches: number;
}

export interface Overview {
  matches: StudioMatch[];
  watching: number;
  /** The last 24 hours on the whole site. Only for admins. */
  today: null | {
    balls: number;
    scored: number;
    predictions: number;
    messages: number;
    blocked: number;
    questions: number;
    accounts: number;
  };
  activity: Activity[];
}
export interface Activity {
  id: number;
  at: string;
  who: string;
  action: string;
  matchId: string | null;
  match: string | null;
  detail: string;
}
export interface Person {
  id: string;
  name: string;
  email: string;
  role: Role;
  shared: boolean;
  mutedUntil: string | null;
  joined: string;
  predictions: number;
  messages: number;
  scores: number;
}
export interface StudioMessage {
  id: number;
  userId: string;
  name: string;
  text: string;
  at: string;
  hidden: boolean;
  matchId: string;
  mutedUntil: string | null;
  role: Role;
}
export interface BlockedMessage {
  id: number;
  name: string;
  text: string;
  at: string;
  matchId: string;
  caughtBy: "rules" | "ai";
}

export interface DataTable {
  name: string;
  label: string;
  about: string;
  keep: string;
  rows: number;
  bytes: number;
  last: string | null;
}
export interface DataOverview {
  store: string;
  region: string | null;
  schema: string;
  bytes: number;
  tables: DataTable[];
}

export interface Health {
  store: string;
  bus: string;
  instances: number;
  watching: number;
  beat: { lastBallMs: number | null; averageMs: number | null; longestMs: number | null };
  ai: {
    providers: string[];
    features: { feature: string; calls: number; failed: number; rejected: number; averageMs: number }[];
    /** Of the demo's last 100 balls, how many have a line by the AI. */
    written: { ai: number; balls: number };
    /** Answers commentary has had since the day's quota began, and how many a day the key is expected to allow. */
    today: number;
    allowed: number;
  };
  questions: {
    id: number;
    at: string;
    matchId: string;
    question: string;
    answer: string;
    refused: boolean;
    source: string;
    ms: number;
  }[];
}
export interface MyHistory {
  stats: { predictions: number; points: number; exact: number; matches: number };
  predictions: {
    id: number;
    matchId: string;
    title: string;
    team: string | null;
    innings: number;
    over: number;
    bucket: Bucket;
    status: string;
    actualRuns: number | null;
    points: number;
    at: string;
  }[];
}
