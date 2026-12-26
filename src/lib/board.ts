import { useEffect } from "react";
import type { MatchInfo } from "../../shared/types.ts";
import { api } from "./api.ts";
import { wearKit } from "./kit.ts";
import { createStore, useStore } from "./store.ts";

/** Every match on the public list. The first is always the demo, whose batting side dresses the site. */
const board = createStore<MatchInfo[] | null>(null);
let users = 0, timer: ReturnType<typeof setInterval> | undefined;
async function read() {
  if (document.hidden && board.get()) return;
  try {
    const { matches } = await api<{ matches: MatchInfo[] }>("GET", "/matches");
    board.set(matches);
    if (matches[0]) wearKit(matches[0].batting.colour, matches[0].bowling.colour);
  } catch { /* offline: the last colours stay on */ }
}
/** Fetched on arrival and every 15 seconds. Pages about one match use the live socket instead. */
export function useBoard() {
  useEffect(() => {
    if (!users++) { void read(); timer = setInterval(read, 15_000); }
    return () => { if (!--users) clearInterval(timer); };
  }, []);
  return useStore(board);
}
