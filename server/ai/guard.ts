/** Checks that text a model wrote contains nothing the data did not. */

const UNITS = ["one", "two", "three", "four", "five", "six", "seven", "eight", "nine"];
const TEENS = "ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen".split(" ");
const TENS = ["twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"];
const ORDINALS = ["second", "third", "fourth", "fifth", "sixth", "seventh", "eighth", "ninth", "tenth"];

const worth = (words: string[], value: (at: number) => number) => words.map((word, at) => [word, value(at)] as const);
/** What each word stands for. "One" and "first" are left out, because "what a good one" counts nothing. */
const WORDS = new Map<string, number>([
  ...worth(UNITS.slice(1), (at) => at + 2),
  ...worth(TEENS, (at) => at + 10),
  ...worth(TENS, (at) => (at + 2) * 10),
  ...worth(ORDINALS, (at) => at + 2),
  ...Object.entries({ zero: 0, duck: 0, couple: 2, brace: 2, hattrick: 3, hundred: 100, century: 100 }),
]);

const unit = `(${UNITS.join("|")})`;
const ten = `(${TENS.join("|")})`;
const units = (word = "") => UNITS.indexOf(word) + 1;
const tens = (word: string) => (TENS.indexOf(word) + 2) * 10;

/** Turns numbers of more than one word into digits, the way people say them. */
const joined = (text: string) =>
  text
    // "seventy five" is 75, not 70 and 5
    .replace(new RegExp(`\\b${ten}(?:[ -]${unit})?\\b`, "g"), (_, t, u) => String(tens(t) + units(u)))
    // "one hundred and 41" is 141, and "a hundred and two" is 102
    .replace(new RegExp(`\\b(?:${unit} )?hundred(?: and (?:(\\d+)|${unit}))?\\b`, "g"), (_, h, n, u) =>
      String((units(h) || 1) * 100 + (Number(n) || units(u))),
    )
    // "one 41" is 141, the way a commentator says a speed
    .replace(new RegExp(`\\b${unit} (\\d\\d)\\b`, "g"), (_, h, n) => String(units(h) * 100 + Number(n)));

/** Every number in a text, in digits or in words. */
export function numbersIn(text: string): number[] {
  const t = joined(
    text
      .toLowerCase()
      .replace(/hat-?\s?trick/g, "hattrick")
      .replace(/half-?\s?centur(y|ies)/g, "fifty"),
  );
  const out = [...t.matchAll(/\d+(?:\.\d+)?/g)].map((m) => Number(m[0]));
  for (const w of t.match(/[a-z]+/g) ?? []) {
    // "Fours", "sixes" and "fifties" too.
    const one = [w, w.replace(/s$/, ""), w.replace(/es$/, ""), w.replace(/ies$/, "y")].find((x) => WORDS.has(x));
    if (one) out.push(WORDS.get(one)!);
  }
  return out;
}

/** Every number in `text` must also appear somewhere in `facts`. */
export const numbersGrounded = (text: string, facts: unknown) => {
  const known = new Set(numbersIn(typeof facts === "string" ? facts : JSON.stringify(facts)));
  return numbersIn(text).every((n) => known.has(n));
};

/** Of all the players in the match, only the ones in `allowed` may be named. */
export const namesGrounded = (text: string, roster: string[], allowed: string[]) => {
  const ok = new Set(allowed.flatMap((n) => n.toLowerCase().split(" ")));
  const said = new Set(text.toLowerCase().match(/[a-z]+/g) ?? []);
  return roster
    .flatMap((n) => n.toLowerCase().split(" "))
    .every((part) => part.length < 4 || ok.has(part) || !said.has(part));
};
