/** What the public pages and Studio's Inbox and Connections pages receive. The matching queries live in server/site. */
export type RequestKind = "demo" | "support" | "report" | "reset";
export interface InboxItem {
  id: number;
  kind: RequestKind;
  at: string;
  name: string;
  email: string;
  detail: Record<string, string>;
  done: boolean;
  userId: string | null;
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
export const DEMO_SIZES = ["Just me", "2 to 10", "11 to 50", "51 to 200", "More than 200"] as const;
export const DEMO_USES = [
  "Club or college matches",
  "A tournament or league",
  "Events for clients",
  "Using the live feed in my app",
  "Something else",
] as const;

const HALF_HOUR = 1_800_000;
const DAY = 86_400_000;
/** Demos are half an hour, on weekdays, from 10:00 to 17:30 in India, from an hour from now to three weeks ahead. */
export function isDemoSlot(at: Date, now = Date.now()) {
  const india = new Date(at.getTime() + 5.5 * 3_600_000);
  const day = india.getUTCDay();
  const minutes = india.getUTCHours() * 60 + india.getUTCMinutes();
  return (
    at.getTime() > now + 2 * HALF_HOUR &&
    at.getTime() < now + 22 * DAY &&
    day > 0 &&
    day < 6 &&
    minutes >= 600 &&
    minutes <= 1050 &&
    at.getTime() % HALF_HOUR === 0
  );
}
/** Every time that could be booked, soonest first. The page leaves out the ones that are gone. */
export function demoSlots(now = Date.now()) {
  const slots: string[] = [];
  for (let t = Math.ceil(now / HALF_HOUR) * HALF_HOUR; t < now + 22 * DAY; t += HALF_HOUR)
    if (isDemoSlot(new Date(t), now)) slots.push(new Date(t).toISOString());
  return slots;
}
