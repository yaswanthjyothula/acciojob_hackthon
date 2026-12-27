import { WICKETS, type Action, type Outcome } from "../../shared/desk.ts";
import { HttpError } from "../core/errors.ts";
import type { Body } from "../core/http.ts";
import { oneOf, whole, words } from "../core/input.ts";

/** Reads what the scoring desk sends. This checks its shape, and the database checks the cricket. */
const bad = (message: string): never => {
  throw new HttpError(400, message);
};

const id = (v: unknown) => (typeof v === "string" && v.length > 0 && v.length < 60 ? v : bad("Choose a player."));
const maybe = <T>(v: unknown, read: (v: unknown) => T) => (v === undefined || v === null ? undefined : read(v));

export const LENGTHS = ["yorker", "full", "good length", "short"] as const;

/** Where a ball went and how it was bowled. A missing detail stays as it was, and null takes it away. */
export function detail(o: Body) {
  const given: Record<string, unknown> = {};
  const take = (name: string, read: (v: unknown) => unknown) => {
    if (o[name] !== undefined) given[name] = o[name] === null ? null : read(o[name]);
  };
  take("length", (v) => oneOf(v, LENGTHS, "Length"));
  take("speed", (v) => whole(v, 30, 180, "Speed"));
  take("angle", (v) => whole(v, 0, 359, "Angle"));
  take("distance", (v) => whole(v, 0, 150, "Distance"));
  if (o.commentary !== undefined) given.commentary = words(o.commentary, 240, "the commentary", true);
  return given;
}

function outcome(sent: unknown): Outcome {
  if (!sent || typeof sent !== "object") return bad("Say what happened to the ball.");
  const o = sent as Body;
  const details = Object.entries(detail(o)).filter(([, v]) => v !== null && v !== "");
  return {
    bat: maybe(o.bat, (v) => whole(v, 0, 6, "Runs")),
    extras: maybe(o.extras, (v) => whole(v, 0, 7, "Extras")),
    extra: maybe(o.extra, (v) => oneOf(v, ["wide", "noball", "bye", "legbye"], "The extra")),
    wicket: maybe(o.wicket, (v) => oneOf(v, WICKETS, "The wicket")),
    out: maybe(o.out, (v) => oneOf(v, ["striker", "non_striker"], "The batter who is out")),
    fielder: maybe(o.fielder, id),
    nextBatter: maybe(o.nextBatter, id),
    bowler: maybe(o.bowler, id),
    ...Object.fromEntries(details),
  };
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A desk that was offline sends everything it queued, oldest first. */
export function actions(body: Body): Action[] {
  const list = body.actions;
  if (!Array.isArray(list) || !list.length || list.length > 60) return bad("Send from 1 to 60 actions.");
  return list.map((sent: unknown): Action => {
    const a = (sent ?? {}) as Body;
    if (typeof a.id !== "string" || !UUID.test(a.id)) return bad("Every action needs an id.");
    const base = { id: a.id, after: whole(a.after, 0, Number.MAX_SAFE_INTEGER, "after") };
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
        return { ...base, kind: "toss", winner: id(a.winner), choice: oneOf(a.choice, ["bat", "bowl"], "The choice") };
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
