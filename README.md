# Krikbuzz Live

Live cricket, from both sides of the score. Fans watch every ball land on a 3D ground, call the next over, chat, and ask the match anything. Scorers get **Studio**, a scoring desk that knows the laws of cricket and keeps working with no signal.

**Live link:** _added on deploy_

[Architecture and trade-offs](ARCHITECTURE.md) | [Folder map](docs/STRUCTURE.md) | [Build plan](docs/PLAN.md)

## Try it in three minutes

1. Open `/match/demo`. A ball is bowled every 2.5 seconds, day and night, with nobody at the controls.
2. Turn your network off for ten seconds, then on. The balls you missed arrive first, in order, then the live ones.
3. Log in as the fan. Call the next over, send a message, and ask "Who has hit the most sixes?" Then ask who will win the toss next week, and it will refuse.
4. Open `/studio` as the admin and start a practice match. Score a ball, then watch the desk tell you how fast fans saw it.

## Test logins

| Role | Email | Password | May do |
|---|---|---|---|
| Fan | `fan@krikbuzz.test` | `fan-pass-2026` | Predict, chat, ask, score practice matches |
| Admin | `admin@krikbuzz.test` | `admin-pass-2026` | Also create matches and teams, moderate chat, add balls to the demo |

Many people share these two, so their names and passwords can't be changed, and admins see email addresses masked.

## Run it

You need Node 22 or newer. You don't need a database, Docker or any keys.

```sh
npm install
npm run dev        # http://localhost:5173
```

This starts a real Postgres inside the Node process, runs the same migrations as production, makes the test logins, and starts bowling.

| Command | What it does |
|---|---|
| `npm test` | Every test: unit, integration and contract |
| `npm run test:contract` | The required endpoints and rules only |
| `npm run verify -- <url>` | The brief, line by line, checked from the outside against any running copy of the site. Prints the evidence for each |
| `npm run load -- <url> [fans] [seconds]` | 50 live fans by default, 10 of whom drop off and come back |
| `npm run format:check`, `npm run typecheck`, `npm run build` | What CI runs before the tests |
| `npm run preview` | The production build on port 4173, with the live security headers. Needs `npm run dev` for its API |

To use real services, copy [.env.example](.env.example) to `.env` and fill in what you have. Each line in it says what it is for.

### Deploy

1. On Supabase, run the files in `db/migrations` in order. `005` starts the simulator with `pg_cron`, and `008` starts the status checks and webhooks.
2. Import the repository on Vercel. Set `DATABASE_URL` (port 6543) and `DATABASE_URL_SESSION` (port 5432), and one AI key if you have one.
3. Tell the database where the site is, so it can send alerts and check itself:
   `insert into krikbuzz.config values ('site_url', 'https://your-app.vercel.app') on conflict (key) do update set value = excluded.value;`

## Feature status

| | Requirement | Status | Code | Proof |
|---|---|---|---|---|
| M1 | Sign up, log in, fan and admin roles enforced on the server | Done | [auth.ts](server/core/auth.ts) | "nobody can sign up as an admin", "losing the admin role takes effect at once" |
| M2 | Every delivery stored with a sequence number, scoreboard right to the ball | Done | [006_scoring_desk.sql](db/migrations/006_scoring_desk.sql) | "stored totals match a recount of the balls" |
| M3 | Every ball within a second, and missed balls replayed before live ones | Done | [hub.ts](server/realtime/hub.ts) | [realtime.test.ts](tests/integration/realtime.test.ts), `npm run load` |
| M4 | One prediction per fan per over, locked when it starts, 10 and 3 points, live leaderboard | Done | [004_rules.sql](db/migrations/004_rules.sql) | "one per over, locked once it starts, scored after it" |
| M5 | Live chat, 5 messages in 10 seconds, abuse blocked with 422 | Done | [moderation.ts](server/ai/moderation.ts) | "even when they arrive together" |
| M6 | AI commentary that never holds up a ball, and grounded "Ask the match" | Done | [server/ai](server/ai) | "throws away a model answer that invents a number" |
| M7 | Phone layout, loading, empty and error states, keyboard and screen reader | Done | [src/fan/match](src/fan/match) | Checked with axe on phone and desktop |
| G1 | Fan-out over more than one instance with Redis pub/sub | Done, tested in CI. Without `REDIS_URL`, Postgres does the same job | [redis-bus.ts](server/realtime/redis-bus.ts) | [redis.test.ts](tests/integration/redis.test.ts) |
| G2 | Innings summary with three highlights | Done | [summary.ts](server/ai/summary.ts) | "written once, with three highlights" |
| Bonus | Push notifications for wickets | Done | [push.ts](server/fan/push.ts) | A real alert arrived 0.9 seconds after the wicket |
| Bonus | Installable app, scorecard works offline | Done | [sw.js](src/sw.js) | Opened with the network off |
| Bonus | Voice "Ask the match" | Done where the browser has speech recognition | [device.ts](src/lib/device.ts) | |

### Beyond the brief

- **Studio:** a one-tap scoring desk with undo, rain, retired hurt and free hits, team sheets read from pasted text, scorers for each match, chat moderation, an activity log, exports, and a page that shows where every piece of data is kept.
- **For other software:** API keys, signed webhooks with retries, Slack, Discord and Zapier, a calendar feed, and a see-through score strip for video streams.
- **Around it:** docs you can run, a status page fed by real checks, two-step login, and Google and GitHub login once their keys are set.

### Known limits

- With no AI key, or when every model is busy, commentary uses built-in lines, questions use built-in routing and chat uses the word rules. Nothing stops working. The AI's lines carry an "AI" tag, so you can always tell.
- Wicket alerts last for the match being played. On an iPhone they need the app on the Home Screen.
- Demo balls are kept for 36 hours. A fan more than 3,000 balls behind, about two hours, starts from the current match.
- There is no email service. Password resets and support questions arrive in Studio's Inbox, and the owner answers them.

## API

Everything except the socket starts with `/api`. Send the token as `Authorization: Bearer <token>`. Errors look like `{ "error": "..." }`. The full reference, with a Run button on the safe calls, is at `/docs` on the site.

| Method and path | Notes |
|---|---|
| `GET /health` | `{ "status": "ok" }` |
| `POST /auth/signup`, `POST /auth/login` | `{ token, user }` |
| `GET /matches`, `GET /matches/:id` | The list, and one match in full |
| `GET /matches/:id/balls?since=<seq>` | `{ balls }`, every ball after `seq` |
| `POST /matches/:id/predictions` | `{ innings, over, bucket }`. `over` counts from 1. Locked or repeated: 409 |
| `GET /matches/:id/leaderboard` | Add `?scope=match` for this match only |
| `POST /matches/:id/chat` | `{ text }`. Too many: 429. Abuse: 422 |
| `POST /matches/:id/ask` | `{ question }` gives `{ answer, refused }` |
| `POST /matches/:id/simulate` | Admins only. `{ balls }` from 1 to 12, default 1 |
| `WS /ws?matchId=<id>&since=<seq>` | Missed balls first, then live ones, each `{ "type": "ball", "seq": n, ... }` |

`since=0` gives every ball of the match being played now. Without `since`, a socket starts with the next live ball.

## AI usage log

**In the product.** A model words the commentary and the innings summary, picks lookups for "Ask the match", and helps moderate chat. AI is **not** used for scoring, results, predictions, points or any arithmetic. Code checks whatever a model writes: see [How is the AI stopped from inventing stats?](ARCHITECTURE.md#how-is-the-ai-stopped-from-inventing-stats)

**In building it.** This project was built with Claude Code. I chose Vercel and Supabase, the 3D landing page, the three bonus features, the owner's side of the product and the list of pages. Claude proposed the architecture and wrote the code, tests and docs. The commits carry my name because I answer for every line, and this log is where the AI's part is recorded.

Things that went wrong on the way, and what caught them:

| Mistake in generated code | How it was found | Fix |
|---|---|---|
| A loop variable hid another one, so every ball was a leg bye. All 8 tests passed | Printing 2,500 balls and reading them | Fixed the loop, added a test for a realistic mix of outcomes |
| The number guard didn't read "sixes" as a number, so an invented count could pass | A unit test for the guard | Handles plurals |
| `web-push` was imported in a way that only worked inside the test runner | Starting the real server | Import fixed |
| Offline mode showed a blank page, because a `Vary` header stopped cached files matching | Reloading in a real browser with the network off | The match ignores `Vary` |
| Reconnecting waited for a dead network to confirm the socket had closed | Cutting the network in the middle of a match | The client drops the socket itself |
| A prediction made while signing up was saved but not shown as picked | Clicking through the page | Reads the current session |
| Every arrival told every fan the new headcount, so 3,000 fans took 57 seconds to get in | Running the load test with a bigger crowd | The count goes out once a second. The same crowd now gets in within a second |
| The score in the page header could be a ball behind the scoreboard | Comparing the two 60 times during a match | Both read one shared score |
| Wicket alerts never fired on a laptop, because only Supabase made the call | Waiting for a real alert | `npm run dev` makes the same call |
