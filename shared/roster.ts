import type { SquadPlayer } from "./types.ts";

export type NewPlayer = Pick<SquadPlayer, "name" | "role" | "style">;
export const SQUAD_LIMIT = 30;

const ROLES: [RegExp, NewPlayer["role"]][] = [
  [/\b(wk|wicket.?keeper|keeper)\b/i, "wk"], [/\b(ar|all.?rounder)\b/i, "ar"], [/\b(bowl|bowler|bowling)\b/i, "bowl"], [/\b(bat|batter|batsman|batting)\b/i, "bat"],
];

/**
 * Reads a team sheet the way people actually send them: one player a line, maybe numbered,
 * maybe with a role after a comma or in brackets. "7. Rohan Das (wk)" and "Rohan Das, bowler, spin" both work.
 */
export function parseRoster(text: string): NewPlayer[] {
  const seen = new Set<string>();
  return text.split(/\r?\n/).flatMap((line): NewPlayer[] => {
    const plain = line.replace(/^\s*(?:\d+\s*[.):-]?|[-*•])\s*/, "").trim();
    const name = plain.split(/[,;\t(\[|]/)[0]!.replace(/\s+/g, " ").trim().slice(0, 40);
    if (!name || seen.has(name.toLowerCase())) return [];
    seen.add(name.toLowerCase());
    const rest = plain.slice(name.length);
    const style = /\b(spin|spinner|off.?break|leg.?break|slow)\b/i.test(rest) ? "spin" : /\b(pace|pacer|fast|medium|seam)\b/i.test(rest) ? "pace" : null;
    const role = ROLES.find(([re]) => re.test(rest))?.[1] ?? (style ? "bowl" : "bat");
    return [{ name, role, style: style ?? (role === "bowl" || role === "ar" ? "pace" : null) }];
  }).slice(0, SQUAD_LIMIT);
}
