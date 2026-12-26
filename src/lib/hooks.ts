import { useEffect, useState, useSyncExternalStore } from "react";
import { getSession, watchSession } from "./api.ts";

export const useSession = () => useSyncExternalStore(watchSession, getSession);

export function useMedia(query: string) {
  const list = matchMedia(query);
  return useSyncExternalStore((fn) => { list.addEventListener("change", fn); return () => list.removeEventListener("change", fn); }, () => matchMedia(query).matches);
}

/** One value shared by the whole app, with no library. */
export function createStore<T>(initial: T) {
  let value = initial;
  const watchers = new Set<() => void>();
  return {
    get: () => value,
    set: (next: T) => { value = next; watchers.forEach((fn) => fn()); },
    watch: (fn: () => void) => { watchers.add(fn); return () => { watchers.delete(fn); }; },
  };
}
export const useStore = <T,>(s: ReturnType<typeof createStore<T>>) => useSyncExternalStore(s.watch, s.get);

const path = createStore(location.pathname);
addEventListener("popstate", () => path.set(location.pathname));
export const usePath = () => useStore(path);
export function go(to: string) {
  history.pushState(null, "", to);
  path.set(location.pathname);
  scrollTo(0, 0);
}

export interface Toast { id: number; text: string; tone: "info" | "good" | "bad" }
export const toasts = createStore<Toast[]>([]);
let next = 1;
export function toast(text: string, tone: Toast["tone"] = "info") {
  const id = next++;
  toasts.set([...toasts.get().slice(-2), { id, text, tone }]);
  setTimeout(() => toasts.set(toasts.get().filter((t) => t.id !== id)), 5000);
}

export function useTitle(title: string) { useEffect(() => { document.title = title; }, [title]); }

export function useNow(ms: number) {
  const [now, set] = useState(Date.now());
  useEffect(() => { const t = setInterval(() => set(Date.now()), ms); return () => clearInterval(t); }, [ms]);
  return now;
}
