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

export function numbersIn(text: string): number[] {
  const out = [...text.matchAll(/\d+(?:\.\d+)?/g)].map((m) => Number(m[0]));
  for (const w of text
    .toLowerCase()
    .replace(/hat-?\s?trick/g, "hattrick")
    .match(/[a-z]+/g) ?? []) {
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
