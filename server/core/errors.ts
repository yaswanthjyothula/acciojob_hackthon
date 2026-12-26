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

const STATUS: Record<string, number> = { invalid: 400, missing: 404, conflict: 409, stale: 409 };

/** The database's own rules refuse with a sentence for the user and a hint. Anything else is a real fault. */
export function asRefusal(err: any): HttpError | null {
  if (err instanceof HttpError) return err;
  return err?.code === "P0001" && STATUS[err.hint]
    ? new HttpError(STATUS[err.hint]!, err.message, { code: err.hint })
    : null;
}
