import { useEffect } from "react";
import type { MatchInfo } from "../../shared/types.ts";
import { api } from "./api.ts";
import { wearKit } from "./kit.ts";
import { createStore, useStore } from "./store.ts";

/** Every match on the public list. The first is always the demo, whose batting side dresses the site. */
const board = createStore<MatchInfo[] | null>(null);
let users = 0;
let timer: ReturnType<typeof setInterval> | undefined;

async function read() {
  if (document.hidden && board.get()) return;
  try {
    const { matches } = await api<{ matches: MatchInfo[] }>("GET", "/matches");
    // A match that is open on the page may already be a ball ahead of this answer.
    board.set(matches.map((m) => board.get()?.find((had) => had.id === m.id && had.seq > m.seq) ?? m));
    if (matches[0]) wearKit(matches[0].batting.colour, matches[0].bowling.colour);
  } catch {
    /* offline: the last colours stay on */
  }
}

/** Called with every ball of a match that is open on the page, so no two scores on a screen ever differ. */
export function moveBoard(m: MatchInfo) {
  const list = board.get();
  if (list?.some((x) => x.id === m.id && x.seq < m.seq)) board.set(list.map((x) => (x.id === m.id ? m : x)));
}

/** Fetched on arrival and every 15 seconds. A match that is open on the page moves its own line with every ball. */
export function useBoard() {
  useEffect(() => {
    if (!users++) {
      void read();
      timer = setInterval(read, 15_000);
    }
    return () => {
      if (!--users) clearInterval(timer);
    };
  }, []);
  return useStore(board);
}
