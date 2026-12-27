import { useSyncExternalStore } from "react";

/** One value shared by the whole app, with no library. */
export function createStore<T>(initial: T) {
  let value = initial;
  const watchers = new Set<() => void>();
  return {
    get: () => value,
    set: (next: T) => {
      value = next;
      watchers.forEach((fn) => fn());
    },
    watch: (fn: () => void) => {
      watchers.add(fn);
      return () => {
        watchers.delete(fn);
      };
    },
  };
}

export const useStore = <T>(s: ReturnType<typeof createStore<T>>) => useSyncExternalStore(s.watch, s.get);
