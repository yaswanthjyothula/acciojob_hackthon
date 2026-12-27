/** Checks that text a model wrote contains nothing the data did not. */

const WORDS: Record<string, number> = {
  zero: 0,
  duck: 0,
  two: 2,
  couple: 2,
  brace: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  eleven: 11,
  twelve: 12,
  thirteen: 13,
  fourteen: 14,
  fifteen: 15,
  sixteen: 16,
  seventeen: 17,
  eighteen: 18,
  nineteen: 19,
  twenty: 20,
  thirty: 30,
  forty: 40,
  fifty: 50,
  sixty: 60,
  seventy: 70,
  eighty: 80,
  ninety: 90,
  hundred: 100,
  century: 100,
  fourth: 4,
  fifth: 5,
  sixth: 6,
  seventh: 7,
  eighth: 8,
  ninth: 9,
  tenth: 10,
  second: 2,
  third: 3,
  hattrick: 3,
};

const UNITS = ["one", "two", "three", "four", "five", "six", "seven", "eight", "nine"];
const TENS = ["twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"];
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
    const n = WORDS[w] ?? WORDS[w.replace(/s$/, "")] ?? WORDS[w.replace(/es$/, "")] ?? WORDS[w.replace(/ies$/, "y")];
    if (n !== undefined) out.push(n);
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
