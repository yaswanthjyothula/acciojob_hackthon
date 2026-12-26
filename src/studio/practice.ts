import { api, refreshSession, type ApiError } from "../lib/api.ts";
import { toast } from "../lib/hooks.ts";
import { go } from "../lib/nav.tsx";

/** Makes a match with two full teams, the toss done and the openers in, and opens its desk. */
export async function startPractice(body: object = {}) {
  try {
    const { id } = await api<{ id: string }>("POST", "/studio/practice", body);
    await refreshSession(); // a fan who starts one may open Studio from now on
    await go(`/studio/match/${id}`);
  } catch (err) {
    toast((err as ApiError).message, "bad");
  }
}
