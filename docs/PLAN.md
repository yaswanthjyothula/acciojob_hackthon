# Build plan

Goal: every mandatory item in the brief working on the live link, then the bonus features.

## Decisions made before writing code

| Question | Choice | Why |
|---|---|---|
| Where does the simulator run? | Inside Postgres, driven by `pg_cron` | Vercel has no always-on process. The match must keep going with zero visitors. |
| Who orders the balls? | A counter on the match row, taken under a row lock | A Postgres sequence can skip numbers and commit out of order. A gap would look like a missed ball. |
| How do instances hear about a ball? | `pg_notify`, or Redis pub/sub when `REDIS_URL` is set | Every hub instance hears every event, so fans can land on any instance. |
| How is the AI kept honest? | Code computes the facts, the model only words them, code checks the wording | A model that never does arithmetic cannot invent a total. |
| What if the AI is down? | Every AI feature has a deterministic fallback | The live feed must never wait for a model. |

## Order of work

1. Schema, cricket engine, seed players
2. Shared scorecard and contract types
3. Auth, API, WebSocket hub with replay
4. Predictions, chat, rate limit, moderation
5. Commentary, "Ask the match", innings summary
6. Match centre UI, then the 3D landing page
7. PWA, wicket push, voice
8. Contract tests, load test with 50 clients, docs, deploy
