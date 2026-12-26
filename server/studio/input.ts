import type { Action, Outcome } from "../../shared/desk.ts";
import { HttpError } from "../core/errors.ts";
import { brokenRules } from "../core/words.ts";

/** Checks for everything Studio accepts. The database checks the cricket; this checks the shape. */
const bad = (message: string): never => {
  throw new HttpError(400, message);
};

export function words(value: unknown, max: number, what: string, optional = false): string {
  const text = typeof value === "string" ? value.replace(/\s+/g, " ").trim() : "";
  if (!text && !optional) bad(`Enter ${what}.`);
  if (text.length > max) bad(`Keep ${what} under ${max} characters.`);
  if (brokenRules(text)) bad("Fans will see that. Choose different words.");
  return text;
}
export function whole(value: unknown, min: number, max: number, what: string): number {
  return Number.isInteger(value) && (value as number) >= min && (value as number) <= max
    ? (value as number)
    : bad(`${what} must be a whole number from ${min} to ${max}.`);
}
export function moment(value: unknown): string | null {
  if (value === null || value === undefined || value === "") return null;
  const at = new Date(String(value));
  return Number.isNaN(at.getTime()) ? bad("Enter a real date and time.") : at.toISOString();
}

const id = (v: unknown) => (typeof v === "string" && v.length > 0 && v.length < 60 ? v : bad("Choose a player."));
const maybe = <T>(v: unknown, read: (v: unknown) => T) => (v === undefined || v === null ? undefined : read(v));
const oneOf =
  <T extends string>(options: readonly T[], what: string) =>
  (v: unknown): T =>
    options.includes(v as T) ? (v as T) : bad(`That isn't a ${what} we know.`);

export const LENGTHS = ["yorker", "full", "good length", "short"] as const;

/** Where a ball went and how it was bowled. All of it optional. */
export function detail(o: any) {
  return {
    ...(o.length !== undefined ? { length: o.length === null ? null : oneOf(LENGTHS, "length")(o.length) } : {}),
    ...(o.speed !== undefined ? { speed: o.speed === null ? null : whole(o.speed, 30, 180, "Speed") } : {}),
    ...(o.angle !== undefined ? { angle: o.angle === null ? null : whole(o.angle, 0, 359, "Angle") } : {}),
    ...(o.distance !== undefined
      ? { distance: o.distance === null ? null : whole(o.distance, 0, 150, "Distance") }
      : {}),
    ...(o.commentary !== undefined ? { commentary: words(o.commentary, 240, "the commentary", true) } : {}),
  };
}

function outcome(o: any): Outcome {
  if (!o || typeof o !== "object") bad("Say what happened to the ball.");
  const { length, speed, angle, distance, commentary } = detail(o);
  return {
    bat: maybe(o.bat, (v) => whole(v, 0, 6, "Runs")),
    extras: maybe(o.extras, (v) => whole(v, 0, 7, "Extras")),
    extra: maybe(o.extra, oneOf(["wide", "noball", "bye", "legbye"], "kind of extra")),
    wicket: maybe(o.wicket, oneOf(["caught", "bowled", "lbw", "run out", "stumped", "hit wicket"], "kind of wicket")),
    out: maybe(o.out, oneOf(["striker", "non_striker"], "batter")),
    fielder: maybe(o.fielder, id),
    nextBatter: maybe(o.nextBatter, id),
    bowler: maybe(o.bowler, id),
    length: length ?? undefined,
    speed: speed ?? undefined,
    angle: angle ?? undefined,
    distance: distance ?? undefined,
    commentary: commentary || undefined,
  };
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A desk that was offline sends everything it queued, oldest first. */
export function actions(body: any): Action[] {
  const list = body?.actions;
  if (!Array.isArray(list) || !list.length || list.length > 60) return bad("Send from 1 to 60 actions.");
  return list.map((a: any): Action => {
    if (!UUID.test(a?.id)) bad("Every action needs an id.");
    const base = { id: a.id as string, after: whole(a.after, 0, Number.MAX_SAFE_INTEGER, "after") };
    switch (a.kind) {
      case "ball":
        return { ...base, kind: "ball", ball: outcome(a.ball) };
      case "undo":
      case "swap":
      case "close":
      case "reopen":
      case "abandon":
        return { ...base, kind: a.kind };
      case "bowler":
        return { ...base, kind: "bowler", player: id(a.player) };
      case "batter":
        return { ...base, kind: "batter", out: id(a.out), in: id(a.in), mistake: a.mistake === true };
      case "toss":
        return { ...base, kind: "toss", winner: id(a.winner), choice: oneOf(["bat", "bowl"], "choice")(a.choice) };
      case "start":
        return { ...base, kind: "start", striker: id(a.striker), nonStriker: id(a.nonStriker), bowler: id(a.bowler) };
      case "revise":
        return {
          ...base,
          kind: "revise",
          overs: whole(a.overs, 1, 50, "Overs"),
          target: maybe(a.target, (v) => whole(v, 1, 1000, "The target")),
        };
      default:
        return bad("That isn't something the desk can do.");
    }
  });
}
