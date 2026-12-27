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

/** Text it can't hold (a null character, half an emoji), or a value that isn't of the column's kind. */
const UNREADABLE = ["22021", "22P05", "22P02", "22003"];

const STATUS: Record<string, number> = { invalid: 400, missing: 404, conflict: 409, stale: 409 };

/** The database's own rules refuse with a sentence for the user and a hint. Anything else is a real fault. */
export function asRefusal(err: any): HttpError | null {
  if (err instanceof HttpError) return err;
  if (UNREADABLE.includes(err?.code)) return new HttpError(400, "That request isn't valid.");
  return err?.code === "P0001" && STATUS[err.hint]
    ? new HttpError(STATUS[err.hint]!, err.message, { code: err.hint })
    : null;
}
