import { HttpError } from "./errors.ts";
import { brokenRules } from "./words.ts";

/** Readers for values that people sent. Each one returns a value of the right kind, or refuses in words they can act on. */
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
  const fits = typeof value === "number" && Number.isInteger(value) && value >= min && value <= max;
  return fits ? value : bad(`${what} must be a whole number from ${min} to ${max}.`);
}

export function moment(value: unknown): string | null {
  if (value === null || value === undefined || value === "") return null;
  const at = new Date(String(value));
  return Number.isNaN(at.getTime()) ? bad("Enter a real date and time.") : at.toISOString();
}

export function oneOf<T extends string>(value: unknown, options: readonly T[], what: string): T {
  return options.find((option) => option === value) ?? bad(`${what} must be one of these: ${options.join(", ")}.`);
}
