import type { Team } from "./types.ts";

/** What the public pages and Studio's Inbox and Connections pages receive. The matching queries live in server/site. */
export type RequestKind = "support" | "report" | "reset";
export interface InboxItem {
  id: number;
  kind: RequestKind;
  at: string;
  name: string;
  email: string;
  detail: Record<string, string>;
  done: boolean;
  userId: string | null;
  /** The public test admin sees that somebody wrote, and not what. */
  sealed?: boolean;
}

export interface ApiKey {
  id: string;
  name: string;
  /** Enough of the key to recognise it. The rest is never stored. */
  start: string;
  createdAt: string;
  usedAt: string | null;
}

export type HookEvent = "wicket" | "over" | "innings" | "result";
export const HOOK_EVENTS: readonly HookEvent[] = ["wicket", "over", "innings", "result"];
export type HookKind = "webhook" | "slack" | "discord" | "zapier";
export interface Hook {
  id: string;
  kind: HookKind;
  url: string;
  matchId: string | null;
  match: string | null;
  events: HookEvent[];
  createdAt: string;
  waiting: number;
  sent: number;
  failed: number;
}

export interface Delivery {
  id: number;
  event: HookEvent | "test";
  at: string;
  state: "waiting" | "sent" | "failed";
  tries: number;
  code: number | null;
  ms: number | null;
  answer: string | null;
}

export type Light = "ok" | "slow" | "down" | "unknown";
export interface StatusPart {
  id: "web" | "api" | "database" | "feed" | "webhooks";
  name: string;
  about: string;
  now: Light;
  ms: number | null;
  /** One entry for each of the last 60 days that was measured. */
  days: {
    day: string;
    checks: number;
    good: number;
    averageMs: number | null;
  }[];
}

export interface Incident {
  at: string;
  until: string | null;
  part: string;
  minutes: number;
}

export interface SiteStatus {
  checkedAt: string;
  since: string | null;
  parts: StatusPart[];
  incidents: Incident[];
}

/** Numbers for the home page, counted from the database. */
export interface SiteFacts {
  balls: number;
  predictions: number;
  messages: number;
  matches: number;
  /** The AI providers that have a key. */
  ai: string[];
  teams: { name: string; short: string; colour: string }[];
}

export interface EmailChoices {
  product: boolean;
  changelog: boolean;
}

export interface LeagueSide {
  team: Team;
  runs: number;
  wickets: number;
  balls: number;
}

export interface LeagueRow {
  team: Team;
  played: number;
  won: number;
  lost: number;
  tied: number;
  points: number;
  /** Net run rate: runs an over scored, less runs an over given away. */
  rate: number;
}

export interface LeagueResult {
  fixture: number;
  /** When the next match began, which is seconds after this one ended. Null until then. */
  at: string | null;
  result: string;
  /** The AI's line about the match, when it wrote one and it checked out. */
  headline: string | null;
  first: LeagueSide;
  second: LeagueSide;
}

/** The demo's matches as a league that starts again every twelve matches. */
export interface League {
  season: number;
  played: number;
  of: number;
  table: LeagueRow[];
  champion: { season: number; team: Team } | null;
  results: LeagueResult[];
}
