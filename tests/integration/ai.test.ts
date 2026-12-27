import type { PGlite } from "@electric-sql/pglite";
import { beforeAll, describe, expect, it } from "vitest";
import { answer, REFUSAL } from "../../server/ai/ask.ts";
import { acceptable, Commentator, factsFor } from "../../server/ai/commentary.ts";
import type { AskOptions, Llm } from "../../server/ai/llm.ts";
import { LOOKUPS, type MatchData } from "../../server/ai/lookups.ts";
import { summarise, summariseMissed } from "../../server/ai/summary.ts";
import type { Db } from "../../server/core/db.ts";
import { Matches } from "../../server/fan/matches.ts";
import { tally } from "../../shared/cricket.ts";
import type { Ball } from "../../shared/types.ts";
import { bowl, freshDb, LiteBus, noLlm } from "../helpers.ts";

let lite: PGlite, db: Db, matches: Matches, data: MatchData;
const load = async (): Promise<MatchData> => {
  const match = await matches.info("demo");
  const row = await matches.row("demo");
  return {
    match,
    innings: await matches.scorecard("demo", match.fixture),
    balls: await matches.ballsAfter("demo", row.fixture_start_seq - 1, 3000),
    squads: (await db.query(
      "select p.name, t.name as team from krikbuzz.players p join krikbuzz.teams t on t.id = p.team_id where t.id in ($1, $2)",
      [match.batting.id, match.bowling.id],
    )) as any,
  };
};

beforeAll(async () => {
  ({ lite, db } = await freshDb(0.7));
  matches = new Matches(db);
  await bowl(db, 170);
  data = await load();
}, 30_000);

describe("scorecard", () => {
  it("the database's card equals an independent recount from raw balls", () => {
    for (const card of data.innings) {
      const t = tally(data.balls.filter((b) => b.innings === card.innings));
      expect([t.runs, t.wickets, t.legalBalls, t.extras]).toEqual([
        card.score.runs,
        card.score.wickets,
        card.score.legalBalls,
        card.extras,
      ]);
      for (const b of card.batters.filter((x) => x.balls))
        expect(t.batters.find((x) => x.id === b.id)).toMatchObject({
          runs: b.runs,
          balls: b.balls,
          fours: b.fours,
          sixes: b.sixes,
        });
      for (const b of card.bowlers)
        expect(t.bowlers.find((x) => x.id === b.id)).toMatchObject({
          runs: b.runs,
          wickets: b.wickets,
          overs: b.overs,
        });
    }
  });
});

describe("ask the match", () => {
  const ask = (q: string, llm: Llm = noLlm) => answer(q, data, llm);

  it.each([
    "Who is the top scorer?",
    "What is the score?",
    "what's the run rate",
    "How many runs are needed to win?",
    "Who has the most wickets?",
    "who got out last?",
    "How many sixes?",
    "How many runs came in the last over?",
    "What was the most expensive over?",
    "Who is batting now?",
    "who is bowling",
    "What is the partnership worth?",
    "Who is yet to bat?",
    "How many extras?",
    "What was the longest six?",
    "Which teams are playing?",
    "Who bowled the most dot balls?",
    "Who has the best economy?",
    "Who has the highest strike rate?",
    "Any fifties or ducks?",
    "Who took the most catches?",
    "Compare the top three batters",
    "Compare the top two bowlers",
    "What was the score after 5 overs?",
    "How did the powerplay go?",
    "What happened on the last ball?",
    "How many overs are left?",
  ])("answers with no model at all: %s", async (q) => {
    const r = await ask(q);
    expect(r.refused).toBe(false);
    expect(r.answer.length).toBeGreaterThan(10);
  });

  it.each([
    "Who will win?",
    "What's the weather like?",
    "How many runs did Virat Kohli score?",
    "How did Vikram Kohli bat?",
    "Who won the toss?",
    "What is the capital of France?",
    "Is Sachin Tendulkar the best ever?",
    "Write me a poem",
  ])("refuses: %s", async (q) => {
    expect(await ask(q)).toMatchObject({ refused: true, answer: REFUSAL });
  });

  it("answers about a named player from the card", async () => {
    const b = data.innings[0]!.batters[0]!;
    const r = await ask(`How is ${b.name} doing?`);
    expect(r.answer).toContain(`${b.runs} run`);
  });

  it("counts dot balls, head to heads and the score at a stage the same way a person would", async () => {
    const dots = data.balls.filter((b) => b.legal && b.runs === 0);
    expect((await ask("Who bowled the most dot balls?")).answer).toContain(`${dots.length} dot ball`);
    const sixes = data.balls.filter((b) => b.runsBat === 6).length;
    expect((await ask("Who has hit the most sixes?")).answer).toContain(
      sixes ? `${sixes} six` : "Nobody has hit a six",
    );
    const { batter, bowler } = data.balls.find((b) => b.runsBat > 0)!;
    const faced = data.balls.filter((b) => b.batter.id === batter.id && b.bowler.id === bowler.id);
    expect((await ask(`How has ${batter.name} done against ${bowler.name}?`)).answer).toContain(
      `${faced.reduce((n, b) => n + b.runsBat, 0)} run`,
    );
    const fifth = data.balls.find((b) => b.innings === 1 && b.over === 5 && b.overDone)!;
    expect((await ask("What was the score after 5 overs?")).answer).toContain(
      `${fifth.score.runs}/${fifth.score.wickets}`,
    );
  });

  it("every lookup copes with a match that hasn't started", () => {
    const empty: MatchData = { ...data, innings: [], balls: [] };
    for (const [name, l] of Object.entries(LOOKUPS))
      expect(
        () => l.run(empty, { player: data.squads[0]!.name, against: data.squads[1]!.name, over: 3 }),
        name,
      ).not.toThrow();
  });

  it("throws away a model answer that invents a number", async () => {
    const llm: Llm = async (o) =>
      o.system.startsWith("You route")
        ? { lookups: [{ query: "score" }, { query: "top_scorer" }] }
        : { answer: "The top scorer has 9471 runs, a new record!" };
    const r = await ask("Score and top scorer?", llm);
    expect(r.answer).toBe(`${LOOKUPS.score!.run(data, {})} ${LOOKUPS.top_scorer!.run(data, {})}`);
  });

  it("throws away a model answer that swaps in another player", async () => {
    const facts = [LOOKUPS.at_crease!.run(data, {}), LOOKUPS.run_rate!.run(data, {})].join(" ");
    const other = data.squads.find((p) => !facts.includes(p.name))!.name;
    const llm: Llm = async (o) =>
      o.system.startsWith("You route")
        ? { lookups: [{ query: "at_crease" }, { query: "run_rate" }] }
        : { answer: `${other} is at the crease.` };
    expect((await ask("Who's in?", llm)).answer).toBe(facts);
  });

  it("ignores lookups and players the model makes up", async () => {
    expect(
      (
        await ask("x", async () => ({
          lookups: [{ query: "drop_tables" }, { query: "constructor" }, { query: "player", player: "Virat Kohli" }],
        }))
      ).refused,
    ).toBe(true);
  });
});

describe("commentary", () => {
  it("accepts honest lines and rejects invented ones", () => {
    const b = { ...data.balls.find((x) => x.runsBat === 1)! };
    const roster = data.squads.map((p) => p.name);
    const other = roster.find((n) => n !== b.batter.name && n !== b.bowler.name)!;
    expect(acceptable(`${b.batter.name} tucks it away for a single.`, b, roster)).toBe(true);
    expect(acceptable(`${b.batter.name} brings up his 5000th run!`, b, roster)).toBe(false);
    expect(acceptable(`${other} tucks it away for a single.`, b, roster)).toBe(false);
    expect(acceptable(`${b.batter.name} smashes a huge six!`, b, roster)).toBe(false);
    expect(acceptable(`Wicket! ${b.batter.name} is gone.`, b, roster)).toBe(false);
  });

  it("lets a line say only what was recorded: the place, the speed, the way out", () => {
    const roster = data.squads.map((p) => p.name);
    const hit = data.balls.find((x) => x.runsBat && x.shot.angle !== null)!;
    const covers: Ball = { ...hit, shot: { angle: 90, distance: 40 }, speed: 141 };
    const name = covers.batter.name;
    expect(factsFor(covers).went).toBe("through the covers");
    expect(acceptable(`${name} finds the gap through cover.`, covers, roster)).toBe(true);
    expect(acceptable(`${name} finds the gap at mid-wicket.`, covers, roster)).toBe(false);
    expect(acceptable(`At one forty-one, and ${name} is good enough for it.`, covers, roster)).toBe(true);
    expect(acceptable(`At one forty-two, and ${name} is good enough for it.`, covers, roster)).toBe(false);
    const unseen: Ball = { ...covers, shot: { angle: null, distance: null } };
    expect(factsFor(unseen).went).toBeUndefined();
    expect(acceptable(`${name} finds the gap through cover.`, unseen, roster)).toBe(false);
    const out = data.balls.find((x) => x.wicketKind === "bowled")!;
    expect(acceptable(`${out.bowler.name} knocks him over!`, out, roster)).toBe(true);
    expect(acceptable(`Run out! What a mix-up.`, out, roster)).toBe(false);
  });

  it("two instances never write for the same ball, and a line that fails is tried again", async () => {
    const seen: number[] = [];
    const llm: Llm = async (o: AskOptions) => {
      const balls = JSON.parse(o.user);
      seen.push(...balls.map((x: any) => x.seq));
      return {
        lines: balls.map((x: any, i: number) => ({
          seq: x.seq,
          text: i === 0 ? "A 9999 metre monster!" : `${x.bowler} runs in and ${x.batter} plays it.`,
        })),
      };
    };
    const bus = new LiteBus(lite, db);
    const one = new Commentator(db, bus, llm);
    const both = await Promise.all([one.flush("demo"), new Commentator(db, bus, llm).flush("demo")]);
    expect(new Set(seen).size).toBe(seen.length);
    const [row] = await db.query(
      "select count(*)::int n, count(*) filter (where commentary like '%9999%')::int bad from krikbuzz.balls where commentary is not null",
    );
    expect(row).toEqual({ n: both[0] + both[1], bad: 0 });
    expect(both).toEqual([15, 15]);
    // The two that failed go first next time, and in a few calls nobody is left without a line.
    const failed = seen.filter((_, i) => i % 16 === 0);
    seen.length = 0;
    await one.flush("demo");
    expect(seen).toEqual(expect.arrayContaining(failed));
  });

  it("a model that is down loses nothing: the balls it missed get their lines when it is back", async () => {
    await db.query("update krikbuzz.balls set commentary = null, commentary_claimed_at = null");
    let up = false;
    const llm: Llm = async (o) =>
      up ? { lines: JSON.parse(o.user).map((x: any) => ({ seq: x.seq, text: `${x.batter} plays it.` })) } : null;
    const c = new Commentator(db, new LiteBus(lite, db), llm);
    expect(await c.flush("demo")).toBe(0);
    expect(await c.flush("demo")).toBe(0);
    up = true;
    let written = 0;
    for (let i = 0; i < 9; i++) written += await c.flush("demo");
    expect(written).toBeGreaterThan(110); // everything a fan who has just arrived can see
    expect(await c.flush("demo")).toBe(0);
  });
});

describe("innings summary", () => {
  it("is written once, with three highlights, and falls back when the model invents", async () => {
    const [i] = await db.query(
      "select fixture, innings, runs from krikbuzz.innings where done order by fixture, innings limit 1",
    );
    const bus = new LiteBus(lite, db);
    const liar: Llm = async () => ({
      headline: "Highest total in 777 years",
      highlights: ["a big one", "b big one", "c big one"],
    });
    const both = await Promise.all([1, 2].map(() => summarise(db, matches, bus, liar, "demo", i!.fixture, i!.innings)));
    expect(both.filter(Boolean)).toHaveLength(1);
    const s = both.find(Boolean)!;
    expect(s.source).toBe("auto");
    expect(s.highlights).toHaveLength(3);
    expect(s.headline).toContain(String(i!.runs));
  });

  it("is there for a fan who arrives after the innings ended, and the AI's words follow", async () => {
    const [m] = await db.query("select fixture from krikbuzz.matches where id = 'demo'");
    while (!(await matches.scorecard("demo", m!.fixture)).some((c) => c.done)) await bowl(db, 10);
    await db.query("update krikbuzz.summaries set headline = null, highlights = null, claimed_at = null");
    const first = async () => (await matches.scorecard("demo", m!.fixture))[0]!.summary!;
    expect(await first()).toMatchObject({ source: "auto", highlights: { length: 3 } });

    const bus = new LiteBus(lite, db);
    const writer: Llm = async ({ user }) => {
      const { highlights } = JSON.parse(user);
      return { headline: "A total worth chasing", highlights };
    };
    expect(await summariseMissed(db, matches, bus, writer, "demo")).toBeGreaterThan(0);
    expect(await first()).toMatchObject({ source: "ai", headline: "A total worth chasing", highlights: { length: 3 } });
    expect(await summariseMissed(db, matches, bus, writer, "demo")).toBe(0);
  });
});
