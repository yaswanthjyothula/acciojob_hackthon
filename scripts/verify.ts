/**
 * npm run verify -- https://your-app.vercel.app
 * Walks through the brief line by line against a running site, from the outside, and prints what holds.
 * It signs up two throwaway fans and deletes them at the end.
 */
import { WebSocket } from "ws";
import { TEST_LOGINS } from "../shared/test-logins.ts";

const base = (process.argv[2] ?? "http://localhost:8787").replace(/\/$/, "");
const demo = "/api/matches/demo";
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function call(method: string, path: string, body?: object, token?: string) {
  const res = await fetch(base + path, {
    method,
    headers: { "content-type": "application/json", ...(token && { authorization: `Bearer ${token}` }) },
    body: body && JSON.stringify(body),
  });
  const text = await res.text();
  return { status: res.status, body: text.startsWith("{") ? JSON.parse(text) : text } as { status: number; body: any };
}

let held = 0;
let broken = 0;
/** Runs one line of the brief. What it returns is printed as the evidence. */
async function check(line: string, test: () => Promise<unknown>) {
  try {
    console.log(`  yes  ${line}: ${await test()}`);
    held++;
  } catch (err) {
    console.log(`  NO   ${line}: ${(err as Error).message}`);
    broken++;
  }
}

function must(ok: unknown, why: string) {
  if (!ok) throw new Error(why);
}

const inOrder = (seqs: number[], from: number) => seqs.every((s, i) => Number.isInteger(s) && s === from + 1 + i);

/** A fan's socket. Keeps every message and when it came. */
class Feed {
  events: any[] = [];
  private socket: WebSocket;
  constructor(since?: number) {
    const query = since === undefined ? "" : `&since=${since}`;
    this.socket = new WebSocket(`${base.replace(/^http/, "ws")}/ws?matchId=demo${query}`);
    this.socket.on("message", (d) => this.events.push({ ...JSON.parse(String(d)), came: Date.now() }));
    this.socket.on("error", () => {});
  }
  get balls() {
    return this.events.filter((e) => e.type === "ball");
  }
  async until<T>(find: () => T | undefined, ms: number, what: string): Promise<T> {
    for (const end = Date.now() + ms; Date.now() < end; await wait(20)) {
      const found = find();
      if (found) return found;
    }
    throw new Error(`${what} didn't come within ${ms / 1000} seconds`);
  }
  live() {
    return this.until(() => this.events.some((e) => e.type === "live"), 10_000, "the live feed");
  }
  close() {
    this.socket.terminate();
  }
}

console.log(`Checking ${base}\n\nThe contract`);
const mark = Date.now().toString(36);
const password = `verify-${mark}`;
const account = (n: number) => ({ email: `verify-${mark}-${n}@example.test`, password, name: `Verify ${n}` });
let fan = "";
let other = "";
let admin = "";

await check("GET /api/health", async () => {
  const { status, body } = await call("GET", "/api/health");
  must(status === 200 && JSON.stringify(body) === '{"status":"ok"}', JSON.stringify(body));
  return JSON.stringify(body);
});
await check("Sign up gives a token and a user", async () => {
  const up = await call("POST", "/api/auth/signup", { ...account(1), role: "admin" });
  must(up.body.token && up.body.user, JSON.stringify(up.body));
  must(up.body.user.role === "fan", "anyone can sign up as an admin");
  fan = up.body.token;
  other = (await call("POST", "/api/auth/signup", account(2))).body.token;
  return `role ${up.body.user.role}, even when the request asks for admin`;
});
await check("Log in gives a token and a user", async () => {
  const wrong = await call("POST", "/api/auth/login", { ...account(1), password: "not-this-one" });
  must(wrong.status === 401, `a wrong password got ${wrong.status}`);
  const { body } = await call("POST", "/api/auth/login", TEST_LOGINS.admin);
  must(body.token && body.user.role === "admin", "the admin test login doesn't work");
  admin = body.token;
  return "the admin test login works, a wrong password gets 401";
});
await check("The demo match is on the list and live", async () => {
  const { matches } = (await call("GET", "/api/matches")).body;
  must(
    matches.some((m: any) => m.id === "demo" && m.status === "live"),
    "no live match with id demo",
  );
  return `${matches.length} listed`;
});
await check("GET balls?since=<seq> gives every ball after it", async () => {
  const since = Math.max(0, (await call("GET", demo)).body.match.seq - 30);
  const { balls } = (await call("GET", `${demo}/balls?since=${since}`)).body;
  const seqs = balls.map((b: any) => b.seq);
  must(seqs.length > 0 && inOrder(seqs, since), "a ball is missing or out of order");
  return `asked from ${since}, got ${seqs[0]} to ${seqs.at(-1)}`;
});

console.log("\nThe live feed");
const feed = new Feed(0);
await check("The scoreboard is right to the ball", async () => {
  await feed.live();
  const last = feed.balls.at(-1)!;
  const innings = feed.balls.filter((b) => b.fixture === last.fixture && b.innings === last.innings);
  const runs = innings.reduce((sum, b) => sum + b.runs, 0);
  const wickets = innings.filter((b) => b.isWicket).length;
  const legal = innings.filter((b) => b.legal).length;
  const { score } = last;
  must(runs === score.runs && wickets === score.wickets && legal === score.legalBalls, "a recount gives another score");
  const rate = legal ? Math.round((runs * 600) / legal) / 100 : 0;
  must(Math.abs(rate - score.runRate) < 0.011, `run rate is ${score.runRate}, a recount gives ${rate}`);
  return `${runs}/${wickets} in ${score.overs}, recounted from ${innings.length} balls`;
});
await check("A ball at least every 3 seconds", async () => {
  const before = feed.balls.length;
  await wait(11_000);
  const times = feed.balls.slice(before - 1).map((b) => Date.parse(b.bowledAt));
  const longest = Math.max(...times.slice(1).map((t, i) => t - times[i]!));
  must(times.length > 3 && longest <= 3000, `the longest wait was ${longest} ms`);
  return `${times.length - 1} balls in 11 seconds, longest wait ${longest} ms`;
});
await check("A ball reaches a fan within a second", async () => {
  const pressed = Date.now();
  const { body } = await call("POST", `${demo}/simulate`, { balls: 1 }, admin);
  const ball = await feed.until(() => feed.balls.find((b) => b.seq === body.seq), 5000, "the ball");
  must(ball.came - pressed < 1000, `it took ${ball.came - pressed} ms`);
  return `${ball.came - pressed} ms from an admin's press to a fan's socket`;
});
await check("A fan who comes back gets every missed ball first", async () => {
  const last = feed.balls.at(-1)!.seq;
  feed.close();
  await wait(6000);
  const back = new Feed(last);
  await back.live();
  const missed = back.balls.length;
  must(missed > 0, "nothing was replayed");
  await back.until(() => back.balls.length > missed, 6000, "a live ball");
  must(
    inOrder(
      back.balls.map((b) => b.seq),
      last,
    ),
    "a ball is missing, repeated or out of order",
  );
  back.close();
  return `left after ${last}, was sent ${missed} missed balls and then the live ones, no gap`;
});

console.log("\nPredictions");
const nextOver = async () => (await call("GET", "/api/matches")).body.matches[0].nextOver;
await check("One prediction per fan per over, before it starts", async () => {
  let made;
  let over;
  for (let i = 0; i < 2 && made?.status !== 201; i++) {
    over = await nextOver(); // an over can start in between, so this gets a second go
    made = await call("POST", `${demo}/predictions`, { ...over, bucket: "6-10" }, fan);
  }
  must(made?.status === 201, `got ${made?.status}: ${JSON.stringify(made?.body)}`);
  const again = await call("POST", `${demo}/predictions`, { ...over, bucket: "0-5" }, fan);
  must(again.status === 409, `a second one got ${again.status}`);
  const wrong = await call("POST", `${demo}/predictions`, { ...over, bucket: "7" }, other);
  must(wrong.status === 400, `a bucket that doesn't exist got ${wrong.status}`);
  return `over ${over.over} accepted, a second try gets 409`;
});
await check("An over that has started is locked", async () => {
  const { match } = (await call("GET", demo)).body;
  const over = Math.max(1, Math.ceil(match.score.legalBalls / 6));
  const late = await call("POST", `${demo}/predictions`, { innings: match.innings, over, bucket: "0-5" }, other);
  must(late.status === 409, `got ${late.status}`);
  return `over ${over} gets 409`;
});
await check("The leaderboard is open to everyone", async () => {
  const { status, body } = await call("GET", `${demo}/leaderboard`);
  must(status === 200 && Array.isArray(body.leaderboard), JSON.stringify(body));
  return `${body.leaderboard.length} fans on it`;
});

console.log("\nChat");
const room = new Feed();
await check("A message reaches the other fans", async () => {
  await room.live();
  const text = `Hello from the checker ${mark}`;
  const sent = Date.now();
  const { status, body } = await call("POST", `${demo}/chat`, { text }, other);
  must(status < 300, `got ${status}: ${JSON.stringify(body)}`);
  const heard = await room.until(() => room.events.find((e) => JSON.stringify(e).includes(text)), 5000, "the message");
  return `${heard.came - sent} ms`;
});
await check("Abuse is blocked with 422", async () => {
  const { status, body } = await call("POST", `${demo}/chat`, { text: "you are a fucking idiot" }, fan);
  must(status === 422, `got ${status}`);
  return `"${body.error}"`;
});
await check("Five messages in ten seconds, then 429", async () => {
  const answers = [];
  for (let i = 1; i <= 5; i++) answers.push((await call("POST", `${demo}/chat`, { text: `Over ${i}` }, other)).status);
  must(answers.at(-1) === 429 && answers.slice(0, 4).every((s) => s < 300), `answers were ${answers.join(", ")}`);
  return "the sixth is refused";
});

console.log("\nAI");
await check("Ask the match answers from the scorecard", async () => {
  const { body } = await call("POST", `${demo}/ask`, { question: "Who is the top scorer?" }, fan);
  const batters = (await call("GET", demo)).body.innings.flatMap((i: any) => i.batters);
  const best = Math.max(...batters.map((b: any) => b.runs));
  must(
    batters.some((b: any) => b.runs >= best - 6 && body.answer.includes(b.name)),
    body.answer,
  );
  return `"${body.answer}"`;
});
await check("It refuses what the data can't answer", async () => {
  const { body } = await call(
    "POST",
    `${demo}/ask`,
    { question: "What was the weather at the 2011 World Cup final?" },
    fan,
  );
  must(body.refused === true && !/\d/.test(body.answer.replace("2011", "")), body.answer);
  return `"${body.answer}"`;
});
await check("Every ball has a line of commentary", async () => {
  const { match } = (await call("GET", demo)).body;
  const { balls } = (await call("GET", `${demo}/balls?since=${Math.max(0, match.seq - 60)}`)).body;
  must(
    balls.every((b: any) => b.type !== "ball" || b.commentary),
    "a ball has none",
  );
  const byAi = balls.filter((b: any) => b.commentarySource === "ai").length;
  return `${byAi} of the last ${balls.length} by the AI, the rest built in`;
});
await check("A finished innings has a summary with 3 highlights", async () => {
  const done = (await call("GET", demo)).body.innings.find((i: any) => i.done);
  if (!done) return "no innings of this match is finished yet, try again in a few minutes";
  must(done.summary?.highlights?.length === 3, JSON.stringify(done.summary));
  return `"${done.summary.headline}"`;
});

console.log("\nRoles");
await check("Only an admin can simulate", async () => {
  const nobody = (await call("POST", `${demo}/simulate`, {})).status;
  const asFan = (await call("POST", `${demo}/simulate`, {}, fan)).status;
  must(nobody === 401 && asFan === 403, `no login got ${nobody}, a fan got ${asFan}`);
  return "no login gets 401, a fan gets 403";
});

console.log("\nBonus");
await check("The app can be installed, opened offline, and send wicket alerts", async () => {
  const app = (await call("GET", "/app.webmanifest")).body;
  const worker = String((await call("GET", "/sw.js")).body);
  const { key } = (await call("GET", "/api/push/key")).body;
  must(app.icons?.length, "no app manifest");
  must(key, "no key for alerts");
  must(
    worker.includes("push"),
    "no service worker (on a laptop only the built site has one: npm run build, then npm run preview)",
  );
  // A browser refuses the whole worker if a single file on its list is missing.
  const files: string[] = JSON.parse(worker.match(/const FILES = (\[.*?\])/)![1]!);
  const found = await Promise.all(files.map((file) => fetch(base + file, { method: "HEAD" })));
  const lost = files.filter((file, i) => {
    // Some servers answer an unknown address with the home page.
    const page = found[i]!.headers.get("content-type")?.includes("html");
    return !found[i]!.ok || (page && file !== "/");
  });
  must(!lost.length, `the service worker can't install, because these are missing: ${lost.join(", ")}`);
  return `manifest and alert key are there, and so are all ${files.length} files the app keeps for offline use`;
});

room.close();
for (const token of [fan, other]) await call("DELETE", "/api/me", { password }, token);
console.log(`\n${held} hold, ${broken} don't.`);
process.exit(broken ? 1 : 0);
