# Krikbuzz Live

A cricket match that never stops. Watch every ball land on a 3D ground, call the next over, chat with other fans, and ask the match anything.

**Live link:** _added on deploy_

[Architecture and trade-offs](ARCHITECTURE.md) | [Build plan](docs/PLAN.md)

## Test logins

| Role | Email | Password |
|---|---|---|
| Fan | `fan@krikbuzz.test` | `fan-pass-2026` |
| Admin | `admin@krikbuzz.test` | `admin-pass-2026` |

They work on the live link and on your own machine. The admin can add extra balls, and nothing else.

## Run it

You need Node 22 or newer. You don't need a database, Docker or any keys.

```sh
npm install
npm run dev        # http://localhost:5173
```

This starts a real Postgres inside the Node process, loads the same migrations as production, and bowls a ball every 2.5 seconds.

| Command | What it does |
|---|---|
| `npm test` | All tests: unit, integration and contract |
| `npm run test:contract` | One test for each line of the required contract |
| `npm run load -- <url>` | 50 live fans, 10 of whom drop off and come back |
| `npm run typecheck` and `npm run build` | Types, then the production build |

To use real services, copy [.env.example](.env.example) to `.env` and fill in what you have.

### Deploy

1. On Supabase, run the files in `db/migrations` in order. The last one starts the simulator with `pg_cron`.
2. Import the repository on Vercel. Set `DATABASE_URL` and `DATABASE_URL_SESSION`, plus one AI key if you have one.
3. Tell the database where the site is, so it can send wicket alerts:
   `insert into krikbuzz.config values ('site_url', 'https://your-app.vercel.app') on conflict (key) do update set value = excluded.value;`

## Feature status

| | Feature | Status | Where to look |
|---|---|---|---|
| M1 | Sign up, log in, fan and admin roles checked on the server | Done | [server/auth.ts](server/auth.ts) |
| M2 | Every ball stored with a sequence number, scoreboard correct to the ball | Done | [db/migrations/003_engine.sql](db/migrations/003_engine.sql) |
| M3 | WebSocket fan-out, and replay of missed balls in order | Done | [server/realtime/hub.ts](server/realtime/hub.ts) |
| M4 | Predict the next over, locked when it starts, scored when it ends | Done | [db/migrations/004_rules.sql](db/migrations/004_rules.sql) |
| M5 | Live chat, 5 messages in 10 seconds, abuse blocked with 422 | Done | [server/ai/moderation.ts](server/ai/moderation.ts) |
| M6 | AI commentary that never holds up a ball, and "Ask the match" | Done | [server/ai](server/ai) |
| M7 | Phone layout, loading, empty and error states, keyboard and screen reader support | Done | [src/match](src/match) |
| G1 | Hub on more than one instance with Redis pub/sub | Done, tested in CI. The live link uses Postgres pub/sub, which does the same job at this size | [server/realtime/redis-bus.ts](server/realtime/redis-bus.ts) |
| G2 | Innings summary with three highlights | Done | [server/ai/summary.ts](server/ai/summary.ts) |
| Bonus | Push notifications for wickets | Done | [server/push.ts](server/push.ts) |
| Bonus | Installable app, scorecard works offline | Done | [src/sw.js](src/sw.js) |
| Bonus | Voice "Ask the match" | Done in Chrome, Edge and Safari | [src/lib/device.ts](src/lib/device.ts) |

### Known limits

- With no AI key, or when the free quota runs out, commentary uses built-in lines, questions use built-in routing and chat uses the word rules. Nothing stops working.
- Wicket alerts last for the match being played, because a new one starts about every ten minutes. On an iPhone they need the app on the Home Screen.
- Balls are kept for 36 hours. A fan away longer than about two hours starts from the current match instead of replaying thousands of balls.

## API

Every address below starts with `/api`. Send the token as `Authorization: Bearer <token>`. Errors look like `{ "error": "..." }`.

| Method and path | Notes |
|---|---|
| `GET /health` | `{ "status": "ok" }` |
| `POST /auth/signup`, `POST /auth/login` | `{ token, user }` |
| `GET /matches`, `GET /matches/:id` | List, and a full snapshot of one match |
| `GET /matches/:id/balls?since=<seq>` | `{ balls }`, every ball after `seq` |
| `POST /matches/:id/predictions` | `{ innings, over, bucket }`, where `over` counts from 1. A locked or repeated over gets 409 |
| `GET /matches/:id/leaderboard` | Add `?scope=match` for this match only |
| `POST /matches/:id/chat` | `{ text }`. Too many gets 429, abuse gets 422 |
| `POST /matches/:id/ask` | `{ question }` gives `{ answer, refused }` |
| `POST /matches/:id/simulate` | Admins only. `{ balls }` from 1 to 12, default 1 |
| `WS /ws?matchId=<id>&since=<seq>` | Not under `/api`. Missed balls first, then live ones, each `{ "type": "ball", "seq": n, ... }` |

`since=0` gives every ball of the match being played now. Without `since`, a socket starts with the next live ball.

## AI usage log

**In the product.** A small model writes commentary and helps moderate chat. A larger one picks lookups for "Ask the match" and words the innings summary. Models are never asked to calculate, and code checks their output: see [How the AI is kept honest](ARCHITECTURE.md#how-the-ai-is-kept-honest).

**In building it.** This project was built with Claude Code (Claude Opus). I set the goal, the stack, the design direction and the features. Claude proposed the architecture and wrote most of the code, tests and docs, which I reviewed. Commits made with it carry a `Co-Authored-By` line.

Things that went wrong on the way, and what caught them:

| Mistake in generated code | How it was found | Fix |
|---|---|---|
| A loop variable hid another one, so every ball was a leg bye. All 8 tests passed | Printing 2,500 balls and reading them | Fixed the loop, added a test for a realistic mix of outcomes |
| The number guard didn't read "sixes" as a number, so an invented count could pass | A unit test for the guard | Handles plurals |
| `web-push` was imported in a way that only worked inside the test runner | Starting the real server | Import fixed |
| Offline mode showed a blank page, because a `Vary` header stopped cached files matching | Reloading in a real browser with the network off | The match ignores `Vary` |
| Reconnecting waited for a dead network to confirm the socket had closed | Cutting the network in the middle of a match | The client drops the socket itself |
| A prediction made while signing up was saved but not shown as picked | Clicking through the page | Reads the current session |
