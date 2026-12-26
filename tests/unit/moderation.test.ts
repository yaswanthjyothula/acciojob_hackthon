import { describe, expect, it } from "vitest";
import { brokenRules, isAbusive } from "../../server/ai/moderation.ts";

describe("moderation rules", () => {
  it.each(["you are an idiot", "f u c k this", "sh1t umpire", "FUUUUCK", "f*ck off", "tu chutiya hai", "bhenchod", "kill yourself", "go die", "you're all pathetic losers", "stfu"])(
    "blocks %s", (t) => expect(brokenRules(t)).toBe(true));
  it.each(["What a shot!", "killer ball from Bala", "he destroyed that bowler", "classic cover drive", "that was a terrible over", "444 on the board", "Come on Hyderabad!!!", "Assam fans here", "Kya shot hai yaar", "100 up, brilliant", "I hate this pitch"])(
    "allows %s", (t) => expect(brokenRules(t)).toBe(false));

  it("asks the model about what the rules miss, and survives it being down", async () => {
    expect(await isAbusive("subtle insult", async () => ({ abusive: true }))).toBe(true);
    expect(await isAbusive("subtle insult", async () => null)).toBe(false);
  });
});
