import { ballWords, chase, oversWords, tally } from "../../shared/cricket.ts";
import type { Ball, BatterRow, BowlerRow, InningsCard, MatchInfo } from "../../shared/types.ts";

export interface MatchData {
  match: MatchInfo;
  innings: InningsCard[];
  balls: Ball[];
  squads: { name: string; team: string; captain?: boolean }[];
}

export interface Args {
  player?: string;
  against?: string;
  over?: number;
  innings?: number;
}

/** Answers in one sentence, or null when the data has nothing to say. */
type Lookup = (d: MatchData, a: Args) => string | null;

const s = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;
const card = (d: MatchData, a: Args) =>
  d.innings.find((i) => i.innings === (a.innings ?? d.match.innings)) ?? d.innings.at(-1);
const allBats = (d: MatchData) => d.innings.flatMap((i) => i.batters.map((b) => ({ ...b, team: i.batting.name })));
const allBowls = (d: MatchData) => d.innings.flatMap((i) => i.bowlers.map((b) => ({ ...b, team: i.bowling.name })));
const best = <T>(rows: T[], by: (r: T) => number) => {
  const top = Math.max(...rows.map(by));
  return rows.filter((r) => by(r) === top);
};

const list = (xs: string[]) => (xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs.at(-1)}`);
const line = (i: InningsCard) =>
  `${i.batting.name} ${i.done ? "made" : "are"} ${i.score.runs}/${i.score.wickets} ${i.done ? "in" : "after"} ${oversWords(i.score.legalBalls)}`;
const batLine = (b: BatterRow) => `${b.name} has ${s(b.runs, "run")} off ${s(b.balls, "ball")}`;
const bowlLine = (b: BowlerRow) => `${b.name} has ${b.wickets} for ${b.runs} in ${oversWords(b.legalBalls)}`;

/** Finds the one squad member a piece of text names, by full name first, then by either half. */
export function findPlayer(d: MatchData, said: string | undefined) {
  const words = new Set((said ?? "").toLowerCase().match(/[a-z]+/g) ?? []);
  const matched = (p: { name: string }) =>
    p.name
      .toLowerCase()
      .split(" ")
      .filter((part) => words.has(part)).length;
  for (const need of [2, 1]) {
    const found = d.squads.filter((p) => matched(p) >= need);
    if (found.length) return found.length === 1 ? found[0]! : null;
  }
  return null;
}

function overStats(d: MatchData, innings: number) {
  const overs = new Map<number, { over: number; runs: number; wickets: number; bowler: string }>();
  for (const b of d.balls) {
    if (b.innings !== innings) continue;
    const o = overs.get(b.over) ?? { over: b.over, runs: 0, wickets: 0, bowler: b.bowler.name };
    o.runs += b.runs;
    o.wickets += Number(b.isWicket);
    overs.set(b.over, o);
  }
  return [...overs.values()];
}

function hits(d: MatchData, kind: "fours" | "sixes") {
  const rows = allBats(d);
  const one = kind === "fours" ? "four" : "six";
  const all = rows.reduce((n, r) => n + r[kind], 0);
  if (!all) return `Nobody has hit a ${one} yet.`;
  const top = best(rows, (r) => r[kind]);
  const most = top[0]![kind];
  const who =
    top.length > 1
      ? `${list(top.map((r) => r.name))} have hit the most, ${most} each`
      : `${top[0]!.name} has hit the most, with ${most}`;
  return `There ${all === 1 ? `has been 1 ${one}` : `have been ${all} ${kind}`} in this match. ${who}.`;
}

/** "Vikram Kohli" must not quietly become our Vikram, so every word said has to be part of the name. */
function exactly(d: MatchData, said: string | undefined) {
  const p = findPlayer(d, said);
  return p && (said!.toLowerCase().match(/[a-z]+/g) ?? []).every((w) => p.name.toLowerCase().includes(w)) ? p : null;
}

/** The only questions the app can answer. Every number below is read or counted, never written by a model. */
export const LOOKUPS: Record<string, { about: string; run: Lookup }> = {
  score: { about: "current score, or who is batting", run: (d) => `${list(d.innings.map(line))}.` },
  run_rate: {
    about: "current run rate",
    run: (d, a) => {
      const c = card(d, a);
      return c ? `${c.batting.name} are scoring at ${c.score.runRate} an over.` : null;
    },
  },
  chase: {
    about: "target, runs needed, required rate, balls left",
    run: (d) => {
      const c = d.innings.at(-1);
      const need = c && chase(c.score, d.match.overs);
      if (!c || !need) return "The first innings is still on, so there is no target yet.";
      if (c.done) return `${d.match.result ?? "The chase is over"}. The target was ${c.score.target}.`;
      return `${c.batting.name} need ${s(need.need, "run")} from ${s(need.ballsLeft, "ball")} to reach ${c.score.target}, at ${need.requiredRate} an over.`;
    },
  },
  top_scorer: {
    about: "highest run scorer in the match, or in one innings",
    run: (d, a) => {
      const rows = (
        a.innings ? (card(d, a)?.batters ?? []).map((b) => ({ ...b, team: card(d, a)!.batting.name })) : allBats(d)
      ).filter((b) => b.balls > 0);
      if (!rows.length || !Math.max(...rows.map((r) => r.runs))) return "Nobody has scored a run yet.";
      const top = best(rows, (r) => r.runs);
      return top.length > 1
        ? `${list(top.map((t) => t.name))} are level at the top with ${s(top[0]!.runs, "run")} each.`
        : `${top[0]!.name} is the top scorer with ${s(top[0]!.runs, "run")} off ${s(top[0]!.balls, "ball")} for ${top[0]!.team}.`;
    },
  },
  top_wicket_taker: {
    about: "leading wicket taker or best bowler",
    run: (d) => {
      const rows = allBowls(d);
      if (!rows.some((r) => r.wickets)) return "No bowler has taken a wicket yet.";
      const top = best(rows, (r) => r.wickets);
      const pick = best(top, (r) => -r.runs)[0]!;
      return `${pick.name} leads with ${s(pick.wickets, "wicket")} for ${s(pick.runs, "run")} for ${pick.team}.`;
    },
  },
  player: {
    about: "how one named player is doing with bat or ball (needs player)",
    run: (d, a) => {
      const p = exactly(d, a.player);
      if (!p) return null;
      const bat = allBats(d).find((b) => b.name === p.name);
      const bowl = allBowls(d).find((b) => b.name === p.name);
      const bits = [
        bat &&
          `${batLine(bat)}, with ${s(bat.fours, "four")} and ${bat.sixes === 1 ? "1 six" : `${bat.sixes} sixes`}. ${bat.out ? `Out: ${bat.out}` : "Not out"}`,
        bowl && bowlLine(bowl),
      ].filter(Boolean);
      return bits.length ? `${bits.join(". ")}.` : `${p.name} of ${p.team} has not batted or bowled in this match yet.`;
    },
  },
  head_to_head: {
    about:
      "how one named batter has done against one named bowler (needs player for the batter and against for the bowler)",
    run: (d, a) => {
      const bat = exactly(d, a.player);
      const bowl = exactly(d, a.against);
      if (!bat || !bowl) return null;
      const faced = d.balls.filter((b) => b.batter.name === bat.name && b.bowler.name === bowl.name);
      if (!faced.length) return `${bat.name} hasn't faced ${bowl.name} in this match.`;
      const out = faced.some((b) => b.isWicket && b.wicketKind !== "run out" && b.out?.name === bat.name);
      return `${bat.name} has ${s(
        faced.reduce((n, b) => n + b.runsBat, 0),
        "run",
      )} off ${s(faced.filter((b) => b.extraType !== "wide").length, "ball")} from ${bowl.name}, and ${out ? "was out to that bowler" : "hasn't been out to that bowler"}.`;
    },
  },
  best_batters: {
    about: "the leading batters side by side, to compare them",
    run: (d, a) => {
      const rows = (a.innings ? (card(d, a)?.batters ?? []) : allBats(d))
        .filter((b) => b.balls > 0)
        .sort((x, y) => y.runs - x.runs || x.balls - y.balls)
        .slice(0, 3);
      return rows.length
        ? `Leading batters: ${list(rows.map((b) => `${b.name} ${b.runs} off ${b.balls} at a strike rate of ${b.strikeRate}`))}.`
        : "Nobody has faced a ball yet.";
    },
  },
  best_bowlers: {
    about: "the leading bowlers side by side, to compare them",
    run: (d, a) => {
      const rows = (a.innings ? (card(d, a)?.bowlers ?? []) : allBowls(d))
        .toSorted((x, y) => y.wickets - x.wickets || x.economy - y.economy)
        .slice(0, 3);
      return rows.length
        ? `Leading bowlers: ${list(rows.map((b) => `${b.name} ${b.wickets} for ${b.runs} in ${oversWords(b.legalBalls)} at ${b.economy} an over`))}.`
        : "Nobody has bowled yet.";
    },
  },
  strike_rate: {
    about: "highest strike rate, or who is scoring quickest",
    run: (d) => {
      const rows = allBats(d).filter((b) => b.balls >= 10);
      if (!rows.length) return "Nobody has faced 10 balls yet, so it's too early for strike rates.";
      const b = best(rows, (r) => r.strikeRate)[0]!;
      return `Of those who have faced 10 balls or more, ${b.name} has the highest strike rate: ${b.strikeRate}, with ${b.runs} off ${b.balls}.`;
    },
  },
  economy: {
    about: "best economy rate, or the most economical bowler",
    run: (d) => {
      const rows = allBowls(d).filter((b) => b.legalBalls >= 6);
      if (!rows.length) return "Nobody has finished an over yet.";
      const b = best(rows, (r) => -r.economy)[0]!;
      return `${b.name} has the best economy: ${b.economy} an over, with ${s(b.runs, "run")} from ${oversWords(b.legalBalls)}.`;
    },
  },
  dot_balls: {
    about: "how many dot balls, or who bowled the most",
    run: (d) => {
      const dots = new Map<string, number>();
      for (const b of d.balls) if (b.legal && b.runs === 0) dots.set(b.bowler.name, (dots.get(b.bowler.name) ?? 0) + 1);
      if (!dots.size) return "There hasn't been a dot ball yet.";
      const top = best([...dots], ([, n]) => n);
      return `This match has had ${s(
        [...dots.values()].reduce((x, y) => x + y, 0),
        "dot ball",
      )}. Most by one bowler: ${list(top.map(([name]) => name))} with ${top[0]![1]}.`;
    },
  },
  milestones: {
    about: "fifties and hundreds, or who is closest to one; ducks; hauls of three or more wickets",
    run: (d) => {
      const bats = allBats(d);
      const fifties = bats.filter((b) => b.runs >= 50);
      const hauls = allBowls(d).filter((b) => b.wickets >= 3);
      const ducks = bats.filter((b) => b.out && !b.runs);
      const top = bats.some((b) => b.runs) ? best(bats, (b) => b.runs)[0]! : null;
      return [
        fifties.length
          ? `Fifty or more: ${list(fifties.map((b) => `${b.name} with ${b.runs}`))}.`
          : `Nobody has reached fifty yet.${top ? ` The highest score is ${top.name}'s ${top.runs}.` : ""}`,
        hauls.length && `Three wickets or more: ${list(hauls.map((b) => `${b.name} with ${b.wickets}`))}.`,
        ducks.length && `Out without scoring: ${list(ducks.map((b) => b.name))}.`,
      ]
        .filter(Boolean)
        .join(" ");
    },
  },
  catches: {
    about: "who has taken the most catches",
    run: (d) => {
      const by = new Map<string, number>();
      for (const b of d.balls)
        if (b.wicketKind === "caught" && b.fielder) by.set(b.fielder, (by.get(b.fielder) ?? 0) + 1);
      if (!by.size) return "Nobody has taken a catch yet.";
      const top = best([...by], ([, n]) => n);
      return `Most catches: ${list(top.map(([name]) => name))} with ${top[0]![1]}.`;
    },
  },
  score_after: {
    about: "the score at the end of one over (needs over; a T20 powerplay ends with over 6)",
    run: (d, a) => {
      if (!a.over) return null;
      const said = d.innings
        .filter((i) => !a.innings || i.innings === a.innings)
        .flatMap((i) => {
          const end = d.balls.find((b) => b.innings === i.innings && b.over === a.over && b.overDone);
          return end ? [`${i.batting.name} were ${end.score.runs}/${end.score.wickets}`] : [];
        });
      return said.length ? `After ${s(a.over, "over")}, ${list(said)}.` : `Over ${a.over} hasn't been completed yet.`;
    },
  },
  last_ball: {
    about: "what happened on the most recent ball",
    run: (d) => {
      const b = d.balls.at(-1);
      return b
        ? `The latest ball, ${b.overText}, was from ${b.bowler.name} to ${b.batter.name}: ${ballWords(b)}. The score is ${b.score.runs}/${b.score.wickets}.`
        : "No ball has been bowled yet.";
    },
  },
  overs_left: {
    about: "how many overs or balls are left in this innings",
    run: (d) => {
      const c = d.innings.at(-1);
      if (!c) return `Each side has ${s(d.match.overs, "over")}.`;
      const left = d.match.overs * 6 - c.score.legalBalls;
      return c.done
        ? `The ${c.batting.name} innings is over.`
        : `${s(left, "ball")} left in the ${c.batting.name} innings, which is ${oversWords(left)}.`;
    },
  },
  at_crease: {
    about: "who is batting right now",
    run: (d) => {
      const c = d.innings.at(-1);
      const inn = c?.batters.filter((b) => !b.out) ?? [];
      return inn.length ? `At the crease: ${list(inn.map((b) => `${b.name} on ${b.runs} off ${b.balls}`))}.` : null;
    },
  },
  current_bowler: {
    about: "who is bowling right now",
    run: (d) => {
      const b = d.balls.at(-1);
      return b ? `${b.bowler.name} bowled the latest ball and has ${b.bowler.wickets} for ${b.bowler.runs}.` : null;
    },
  },
  sixes: { about: "how many sixes, or who has hit the most", run: (d) => hits(d, "sixes") },
  fours: { about: "how many fours, or who has hit the most", run: (d) => hits(d, "fours") },
  boundaries: {
    about: "how many boundaries, fours and sixes together",
    run: (d) => `${hits(d, "fours")} ${hits(d, "sixes")}`,
  },
  extras: {
    about: "extras, wides and no-balls conceded",
    run: (d) => `${list(d.innings.map((i) => `${i.bowling.name} have given away ${s(i.extras, "extra")}`))}.`,
  },
  last_wicket: {
    about: "the most recent wicket",
    run: (d) => {
      const w = d.balls.findLast((b) => b.isWicket);
      if (!w) return "No wicket has fallen yet.";
      // In a run out this may not be the batter who faced.
      const row = d.innings.flatMap((i) => i.batters).find((b) => b.id === w.out!.id)!;
      return `${row.name} was the last to go, ${w.wicketKind} for ${row.runs} off ${row.balls}, with ${w.batting} on ${w.score.runs}/${w.score.wickets}. The bowler was ${w.bowler.name}.`;
    },
  },
  fall_of_wickets: {
    about: "all wickets that have fallen",
    run: (d, a) => {
      const inn = a.innings ?? d.match.innings;
      const w = d.balls.filter((b) => b.isWicket && b.innings === inn);
      return w.length
        ? `${s(w.length, "wicket")} down: ${list(w.map((b) => `${b.out!.name} at ${b.score.runs}/${b.score.wickets}`))}.`
        : "No wicket has fallen in this innings.";
    },
  },
  over: {
    about: "runs in one over: a numbered over (needs over), or the last completed one",
    run: (d, a) => {
      const inn = a.innings ?? d.match.innings;
      const rows = overStats(d, inn);
      const finished = rows.filter((o) => d.balls.some((b) => b.innings === inn && b.over === o.over && b.overDone));
      const o = a.over ? rows.find((r) => r.over === a.over) : finished.at(-1);
      if (!o)
        return a.over
          ? `Over ${a.over} has not been bowled in this innings.`
          : "No over has been completed in this innings yet.";
      return `Over ${o.over}, bowled by ${o.bowler}, went for ${s(o.runs, "run")}${o.wickets ? ` with ${s(o.wickets, "wicket")}` : ""}.`;
    },
  },
  costliest_over: {
    about: "most expensive or biggest over",
    run: (d) => {
      const rows = d.innings.flatMap((i) => overStats(d, i.innings).map((o) => ({ ...o, team: i.batting.name })));
      if (!rows.length) return null;
      const o = best(rows, (r) => r.runs)[0]!;
      return `The biggest over so far is over ${o.over} of the ${o.team} innings: ${s(o.runs, "run")} off ${o.bowler}.`;
    },
  },
  partnership: {
    about: "current partnership",
    run: (d) => {
      const now = d.balls.filter((b) => b.innings === d.match.innings);
      const since = now.slice(now.findLastIndex((b) => b.isWicket) + 1);
      if (!since.length) return "A new partnership is just starting.";
      const t = tally(since);
      return `The current partnership is worth ${s(t.runs, "run")} off ${s(t.legalBalls, "legal ball")}.`;
    },
  },
  yet_to_bat: {
    about: "who is still to bat",
    run: (d) => {
      const c = d.innings.at(-1);
      return c
        ? c.yetToBat.length
          ? `Still to bat for ${c.batting.name}: ${list(c.yetToBat)}.`
          : `Everyone in the ${c.batting.name} side has batted.`
        : null;
    },
  },
  fastest_ball: {
    about: "fastest delivery",
    run: (d) => {
      const timed = d.balls.filter((b) => b.speed !== null);
      if (!timed.length) return "No ball speeds have been recorded in this match.";
      const b = best(timed, (x) => x.speed!)[0]!;
      return `The fastest ball so far is ${b.speed} km/h, from ${b.bowler.name}.`;
    },
  },
  longest_six: {
    about: "longest or biggest six",
    run: (d) => {
      const six = d.balls.filter((b) => b.runsBat === 6);
      if (!six.length) return "Nobody has hit a six yet.";
      const known = six.filter((b) => b.shot.distance !== null);
      if (!known.length) return "Sixes have been hit, but nobody has recorded how far they went.";
      const b = best(known, (x) => x.shot.distance!)[0]!;
      return `${b.batter.name} hit the longest six so far: ${b.shot.distance} metres off ${b.bowler.name}.`;
    },
  },
  teams: { about: "which teams are playing", run: (d) => `${d.match.home.name} are playing ${d.match.away.name}.` },
  toss: {
    about: "who won the toss and what they chose",
    run: (d) => {
      const t = d.match.toss;
      if (!t) return null; // the simulator has no toss, so there is nothing to say
      return `${t.winner === d.match.home.id ? d.match.home.name : d.match.away.name} won the toss and chose to ${t.choice}.`;
    },
  },
  captains: {
    about: "who captains each side",
    run: (d) => {
      const c = d.squads.filter((p) => p.captain);
      return c.length
        ? `${list(c.map((p) => `${p.name} captains ${p.team}`))}.`
        : "The scorer hasn't recorded who the captains are.";
    },
  },
  venue: {
    about: "where the match is being played",
    run: (d) => (d.match.venue ? `This match is at ${d.match.venue}.` : null),
  },
  result: { about: "who won, once the match is over", run: (d) => (d.match.result ? `${d.match.result}.` : null) },
};
