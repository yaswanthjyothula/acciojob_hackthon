/** An error whose message is safe, and written, for the person using the app. */
export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
    public extra: Record<string, unknown> = {},
  ) {
    super(message);
  }
}

/** What went wrong, in words, for the log. */
export const reason = (err: unknown) => (err instanceof Error ? err.message : String(err));

/** Text it can't hold (a null character, half an emoji), or a value that isn't of the column's kind. */
const UNREADABLE = new Set(["22021", "22P05", "22P02", "22003"]);

const STATUS: Record<string, number> = { invalid: 400, missing: 404, conflict: 409, stale: 409 };

/** The database's own rules refuse with a sentence for the user and a hint. Anything else is a real fault. */
export function asRefusal(err: unknown): HttpError | null {
  if (err instanceof HttpError) return err;
  const { code = "", hint = "" } = (err ?? {}) as { code?: string; hint?: string };
  if (UNREADABLE.has(code)) return new HttpError(400, "That request isn't valid.");
  const status = code === "P0001" && STATUS[hint];
  return status ? new HttpError(status, reason(err), { code: hint }) : null;
}
