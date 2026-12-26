// Whole words only, after undoing common disguises, so "class" and "Dickens" stay fine.
const BLOCKED = new Set(
  (
    "fuck fucker fuckers fucking fucked motherfucker motherfucking shit bullshit shithead bitch bitches bastard bastards asshole assholes " +
    "arsehole dick dickhead cunt cunts slut sluts whore whores wanker prick pussy retard retarded faggot fag nigger nigga paki chink " +
    "chutiya chutiye chutiyapa madarchod maderchod behenchod bhenchod benchod bhosdike bhosdiwale gandu gaand lund lauda lawda randi harami haramkhor " +
    "kamina kutte kuttiya kys lanjakodaka lanja puka dengey modda thevidiya punda otha"
  ).split(" "),
);
const PHRASES = [
  /\b(kill|hang|shoot|rape)\s+(yo?urself|urself|you|u|him|her|them)\b/,
  /\bgo\s+(and\s+)?die\b/,
  /\b(you|u|ur|you're|youre|he|she|they|all of you)\b[^.!?]{0,20}\b(idiot|idiots|stupid|moron|morons|dumb|loser|losers|trash|garbage|pathetic|worthless|disgusting|scum)\b/,
  /\b(shut up|stfu|gtfo|wtf)\b/,
  /\bi (hate|will find|will beat) (you|u)\b/,
];

export function normalise(text: string) {
  return text
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f\u200b-\u200f\ufeff]/g, "")
    .replace(/[@4]/g, "a")
    .replace(/[1!|]/g, "i")
    .replace(/3/g, "e")
    .replace(/0/g, "o")
    .replace(/[$5]/g, "s")
    .replace(/7/g, "t")
    .replace(/\*/g, "u")
    .replace(/(.)\1{2,}/g, "$1");
}

export function brokenRules(text: string): boolean {
  const plain = text.toLowerCase();
  const t = normalise(text);
  // "f u c k" and "f.u.c.k": join runs of single letters back together.
  const joined = t.replace(/\b(?:[a-z][\s._-]+){2,}[a-z]\b/g, (m) => m.replace(/[^a-z]/g, ""));
  return [plain, t, joined].some(
    (v) => (v.match(/[a-z']+/g) ?? []).some((w) => BLOCKED.has(w)) || PHRASES.some((p) => p.test(v)),
  );
}
