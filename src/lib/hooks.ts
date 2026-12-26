import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { api, ApiError, getSession, watchSession } from "./api.ts";
import { createStore } from "./store.ts";

export const useSession = () => useSyncExternalStore(watchSession, getSession);

export function useMedia(query: string) {
  return useSyncExternalStore(
    (fn) => {
      const list = matchMedia(query);
      list.addEventListener("change", fn);
      return () => list.removeEventListener("change", fn);
    },
    () => matchMedia(query).matches,
  );
}
export const useCalm = () => useMedia("(prefers-reduced-motion: reduce)");

export interface Toast {
  id: number;
  text: string;
  tone: "info" | "good" | "bad";
}
export const toasts = createStore<Toast[]>([]);
let next = 1;
export function toast(text: string, tone: Toast["tone"] = "info") {
  const id = next++;
  toasts.set([...toasts.get().slice(-2), { id, text, tone }]);
  setTimeout(() => toasts.set(toasts.get().filter((t) => t.id !== id)), 5000);
}

export function useTitle(title: string) {
  useEffect(() => {
    document.title = title;
  }, [title]);
}

export function useNow(ms: number) {
  const [now, set] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => set(Date.now()), ms);
    return () => clearInterval(t);
  }, [ms]);
  return now;
}

/** Fetches something for a page, keeps the old answer on screen while a newer one loads, and says what went wrong. */
export function useLoad<T>(path: string | null, every = 0) {
  const [state, set] = useState<{ path: string | null; data: T | null; error: ApiError | null }>({
    path,
    data: null,
    error: null,
  });
  const latest = useRef(path);
  latest.current = path;
  const reload = useCallback(async () => {
    if (!path) return;
    try {
      const data = await api<T>("GET", path);
      if (latest.current === path) set({ path, data, error: null });
    } catch (err) {
      if (latest.current === path)
        set((s) => ({ path, data: s.path === path ? s.data : null, error: err as ApiError }));
    }
  }, [path]);
  useEffect(() => {
    void reload();
    if (!every) return;
    const t = setInterval(() => {
      if (!document.hidden) void reload();
    }, every);
    return () => clearInterval(t);
  }, [reload, every]);
  const mine = state.path === path;
  return { data: mine ? state.data : null, error: mine ? state.error : null, reload };
}

/** Runs what a button or a form does: whether it is still going, and what went wrong in words. */
export function useSend() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const send = async (work: () => Promise<unknown>) => {
    setBusy(true);
    setError("");
    try {
      await work();
      return true;
    } catch (err) {
      setError((err as Error).message);
      return false;
    } finally {
      setBusy(false);
    }
  };
  return { busy, error, send };
}
/** What was typed into a form, by field name. */
export const formValues = (form: HTMLFormElement) => Object.fromEntries(new FormData(form)) as Record<string, string>;
