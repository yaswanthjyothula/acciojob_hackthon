import type { User } from "../../shared/types.ts";

export class ApiError<Answer = unknown> extends Error {
  /** `data` is the whole answer: a refused press at the scoring desk still brings the desk back. */
  constructor(
    public status: number,
    message: string,
    public data: { error?: string; code?: string; retryAfterMs?: number } & Partial<Answer> = {} as Partial<Answer>,
  ) {
    super(message);
  }
  get code() {
    return this.data.code;
  }
  get retryAfterMs() {
    return this.data.retryAfterMs;
  }
}

export interface Session {
  token: string;
  user: User;
}

const KEY = "krikbuzz.session";
const read = (): Session | null => {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? "null");
  } catch {
    return null; // private mode, or a damaged entry
  }
};

let session = read();

const watchers = new Set<() => void>();
const tell = () => watchers.forEach((fn) => fn());
export const getSession = () => session;
export const watchSession = (fn: () => void) => {
  watchers.add(fn);
  return () => {
    watchers.delete(fn);
  };
};

export function setSession(next: Session | null) {
  session = next;
  try {
    if (next) localStorage.setItem(KEY, JSON.stringify(next));
    else localStorage.removeItem(KEY);
  } catch {
    /* session lasts until reload */
  }
  tell();
}

// Logging in or out in one tab does the same in the others.
addEventListener("storage", (e) => {
  if (e.key === KEY) {
    session = read();
    tell();
  }
});

/** A saved session can be days old. Check that it still works, and what its owner may do now. */
export async function refreshSession() {
  if (!session) return;
  const { token } = session;
  try {
    const { user } = await api<{ user: User }>("GET", "/me");
    if (session?.token === token) setSession({ token, user });
  } catch {
    /* offline: keep it. Expired: api() has already logged out. */
  }
}

interface Extra {
  /** A login other than the one that is saved. */
  token?: string;
  headers?: Record<string, string>;
}

/** Calls our own API. Every failure, even no network at all, ends up as an ApiError with words for the person. */
export async function api<T = unknown>(
  method: string,
  path: string,
  body?: unknown,
  { token = session?.token, headers = {} }: Extra = {},
): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api${path}`, {
      method,
      headers: {
        ...(body !== undefined ? { "content-type": "application/json" } : {}),
        ...(token ? { authorization: `Bearer ${token}` } : {}),
        ...headers,
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiError(0, "You seem to be offline. Check your connection and try again.");
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 401 && token && session?.token === token && !path.startsWith("/auth/")) setSession(null);
    throw new ApiError(res.status, data.error ?? "The server didn't answer properly. Try again.", data);
  }
  return data;
}

/** Puts a file in the person's downloads. */
function saveFile(name: string, content: Blob) {
  const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(content), download: name });
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
}

/** Saves a file that only a signed-in person may fetch. */
export async function download(path: string, name: string) {
  const res = await fetch(`/api${path}`, {
    headers: session ? { authorization: `Bearer ${session.token}` } : {},
  }).catch(() => null);
  if (!res?.ok)
    throw new ApiError(res?.status ?? 0, "The file couldn't be downloaded. Check your connection and try again.");
  saveFile(name, await res.blob());
}
