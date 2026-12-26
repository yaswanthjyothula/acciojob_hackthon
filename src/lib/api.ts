import type { User } from "../../shared/types.ts";

export class ApiError extends Error {
  constructor(public status: number, message: string, public code?: string, public retryAfterMs?: number) { super(message); }
}

interface Session { token: string; user: User }
const KEY = "krikbuzz.session";
let session: Session | null = null;
try { session = JSON.parse(localStorage.getItem(KEY) ?? "null"); } catch { /* private mode, or a damaged entry */ }

const watchers = new Set<() => void>();
export const getSession = () => session;
export const watchSession = (fn: () => void) => { watchers.add(fn); return () => { watchers.delete(fn); }; };
export function setSession(next: Session | null) {
  session = next;
  try { if (next) localStorage.setItem(KEY, JSON.stringify(next)); else localStorage.removeItem(KEY); } catch { /* session lasts until reload */ }
  watchers.forEach((fn) => fn());
}

export async function api<T = any>(method: string, path: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api${path}`, {
      method,
      headers: { ...(body ? { "content-type": "application/json" } : {}), ...(session ? { authorization: `Bearer ${session.token}` } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiError(0, "You seem to be offline. Check your connection and try again.");
  }
  const data: any = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 401 && session && !path.startsWith("/auth/")) setSession(null);
    throw new ApiError(res.status, data.error ?? "The server didn't answer properly. Try again.", data.code, data.retryAfterMs);
  }
  return data;
}
