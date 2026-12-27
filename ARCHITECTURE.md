# Architecture

## The whole system

```mermaid
flowchart LR
  subgraph Browser
    UI["React app<br/>3D ground, scorecard"]
    SW["Service worker<br/>offline shell, alerts"]
  end
  subgraph Vercel["Vercel, Mumbai"]
    CDN["Static files"]
    A["Node instance A<br/>API and WebSocket hub"]
    B["Node instance B<br/>API and WebSocket hub"]
  end
  subgraph Supabase["Supabase Postgres, Mumbai"]
    CRON["pg_cron<br/>a ball every 2.5 s"] --> ENG["Cricket engine<br/>one transaction per ball"]
    ENG --> T[("Tables")]
    ENG -- "NOTIFY" --> CH(("Channel"))
  end
  AI["AI provider"]
  UI -- HTTPS --> A
  UI <-- WebSocket --> A
  UI <-- WebSocket --> B
  CDN --> UI
  CH -- LISTEN --> A
  CH -- LISTEN --> B
  A <--> T
  B <--> T
  A -. "after the ball is out" .-> AI
  ENG -- "wicket" --> A -- "Web Push" --> SW
```

**The database plays the match.** Vercel has no process that stays up, but the match has to go on with nobody watching. So the simulator is a Postgres procedure that `pg_cron` starts every minute. Each run bowls for 61 seconds and the next one queues behind it, so there is no pause between them. If it ever stalls, any server with a fan connected notices within about a second and bowls the ball itself. A row lock means a ball can't be bowled twice.

**One ball is one transaction.** The ball, both players' figures, the innings total, any prediction results and the notification are saved together or not at all. The scoreboard can't disagree with the ball list.

## What happens to one ball

```mermaid
sequenceDiagram
  participant DB as Postgres
  participant Hub as Hub (every instance)
  participant Fan
  participant AI
  DB->>DB: lock match, seq + 1, save everything
  DB-->>Hub: NOTIFY ball 512
  Hub->>Fan: ball 512, with an instant built-in line
  Hub->>AI: a small batch of recent balls
  AI-->>Hub: one line for each
  Hub->>Hub: check every number and name
  Hub->>Fan: better commentary for ball 512
```

### When the AI is slow, busy or used up

The app has to work on a free AI key, so it expects trouble.

- **Balls share a call.** They wait up to six seconds for company. A wicket or a six goes at once.
- **Two models are better than one.** If the first hasn't answered after a few seconds, the next is asked as well, and the first good answer wins.
- **A model that fails gets a rest:** 15 seconds when it's overloaded, or as long as the provider asks when its quota is used up.
- **Nothing is lost.** A ball whose call failed, or whose line didn't pass the check, goes into the next call.
- **The day's quota lasts the day.** The more of `AI_DAILY_CALLS` is used, the longer balls wait for each other.
- **Nobody watching, nothing written.** When the first fan arrives, the last 120 balls are caught up, newest first.

Fans can tell the lines apart: the AI's carry a small "AI" tag, and Studio's Health page counts them.

## How does a reconnecting fan get missed balls?

1. The browser remembers the last `seq` it showed, and reconnects with `?since=<seq>`. Phones often lose a connection without being told, so after 4 silent seconds it asks the server for a sign of life, and starts again if none comes within 3 more.
2. The hub marks the new socket as "catching up". Live balls aren't sent to it yet.
3. It sends everything after `seq`: from memory if the last 1,000 balls cover it, otherwise from the database in pages.
4. In one step that nothing can interrupt, it sends whatever arrived meanwhile and marks the socket live.

Balls bowled during the replay therefore arrive once, in order, after the missed ones. The server tracks each socket's last `seq` and only sends the next number. The browser checks as well: if it sees a gap, it reconnects from the last good ball.

This depends on sequence numbers having no gaps. A Postgres `SEQUENCE` skips numbers after a rollback and can commit out of order, so the counter is a column on the match row, raised under its lock.

Notifications can be lost, and Supabase's free plan lets only 15 instances listen at a time. So every instance also compares its last ball with the database once a second, and fetches whatever it lacks. Everything else, such as chat, results and AI lines, is written down for five minutes in `announcements`, each with a number. An instance that can't listen reads that table twice a second. One that can listen checks it every five seconds, and asks for a new line if the old one has gone quiet. Whatever was both heard and read is passed on once.

An instance with no fans left hangs up after five seconds, before Vercel puts it to sleep. Otherwise its open line would count towards the 15.

## Scoring by hand

The simulator and the scorer's desk both end in one function, `record_ball`, so there is one set of cricket rules.

1. A tap shows on the desk at once. [shared/desk.ts](shared/desk.ts) is the browser's copy of the rules, and a test plays random balls through both copies and fails if they disagree.
2. The tap waits in a queue on the device, so a dead signal or a reload loses nothing.
3. Each tap has its own id, so sending it twice counts once. It also carries the last `seq` the scorer had seen, so two scorers can't both score the same ball: the second gets 409 and is asked what to do.
4. **Undo never deletes.** It puts back the state saved before the ball and adds a row of kind `undo` with the next `seq`. A fan who was offline hears about the correction the same way as a ball.

### Who may do what

The server checks every call against one list, [access.ts](server/studio/access.ts), and reads the role from the database each time. The browser only hides what wouldn't work.

| | Fan | Admin | Owner |
|---|---|---|---|
| Create teams and matches, and score them | Their own | Their own | All |
| Score somebody else's match | Where they were added as a scorer | Where they were added as a scorer | All |
| See every match and its audience, moderate chat | No | Yes, except the test admin | Yes |
| Decide what the public list shows | Asks for a place | Yes | Yes |
| Give people roles | No | No | Yes |

A match is `link` (only for people with its address), `asked` or `public`. The list, the calendar and the counts on the home page read public matches only. So anyone can run a match, and it takes an admin to put one in front of everybody.

The test admin's password is in the README, so that login is treated as a stranger. It gets the demo, the public list and whatever the test logins made. Link-only matches, the names of people who haven't taken part, and messages to support stay closed to it, on every page and in every table of Studio. One test logs in as it, reads all of them, and looks for seven things it shouldn't find.

## A match after it ends

The demo starts a new match seconds after the last one, so its results need a place of their own. Each one is a `fixture` with its own page, `/match/demo/<fixture>`, built from the stored scorecard. Twelve fixtures make a season, in which each side meets every other side twice. [league.ts](server/site/league.ts) works out the table from the innings totals when somebody asks for it: two points a win, one for a tie, then net run rate, where a side that was bowled out counts as having used all its overs. Nothing about the league is stored, so it can't disagree with the scorecards.

## How is the AI stopped from inventing stats?

A model never sees a question and a pile of data together with the job of working out an answer.

| Feature | The model may | Code does | If the check fails |
|---|---|---|---|
| Ask the match | Pick from 36 fixed lookups, and join their sentences | Runs the lookups and writes every number | The plain sentences are shown |
| Commentary | Word one ball's facts | Rejects any number, player, event or place on the field that isn't in that ball | The built-in line stays, and the ball is tried again |
| Innings summary | Word a headline and three highlights | Picks the highlights and checks the wording | The built-in summary is used |
| Moderation | Block what the word list misses | Blocks known abuse at once | The word list decides |

If no lookup fits, there are no facts, so the answer is a refusal. The model can't talk its way around that, because it doesn't write the refusal either. The same questions work with the AI switched off, through built-in routing.

Limits: the guard checks that numbers and names are real, not that a sentence is well put. For one lookup, code writes the entire answer, so most answers carry no such risk.

## Data model

```mermaid
erDiagram
  matches ||--o{ innings : "has, for each fixture"
  matches ||--o{ balls : "seq, no gaps"
  innings ||--o{ batting : has
  innings ||--o{ bowling : has
  innings ||--o| summaries : has
  teams ||--o{ players : has
  users ||--o{ predictions : makes
  users ||--o{ chat : writes
  matches ||--o{ predictions : on
  matches { text id PK "demo" }
  matches { bigint last_seq "the counter" }
  matches { int fixture "goes up when a new match starts" }
  matches { text listing "link, asked or public" }
  balls { text match_id PK }
  balls { bigint seq PK }
  balls { int score_runs "the score after this ball" }
  predictions { text bucket "0-5, 6-10 or 11+" }
  predictions { int over_no "unique per fan" }
```

### Where everything is stored

All of it is in one Postgres schema, `krikbuzz`, on Supabase in Mumbai. Studio's Data page shows the same list live.

| Data | Tables | Kept |
|---|---|---|
| Every delivery and correction | `balls`, `ball_undo` | Demo: 36 hours. Matches scored by people: until the match is deleted. Undo works for 3 days |
| Match state and scorecards | `matches`, `innings`, `batting`, `bowling`, `lineups`, `summaries` | Until the match is deleted. The demo's player cards: 7 days |
| Teams | `teams`, `players` | Until deleted. A team or player that a scorecard still names is only hidden |
| Accounts | `users`, `match_scorers`, `api_keys` | Until deleted. Passwords are scrypt hashes, keys are SHA-256 hashes |
| Predictions and points | `predictions` | Until the account is deleted |
| Chat | `chat`, `chat_blocked` | 7 days |
| Questions and AI counters | `ask_log`, `ai_stats` | 14 days, without names |
| Studio's log and taps | `audit`, `desk_actions` | 90 days, 3 days |
| Alerts and webhooks | `push_subscriptions`, `hooks`, `deliveries` | Until the match ends, until removed, 14 days |
| Public pages | `requests`, `email_choices`, `checks` | 180 days, until changed, 90 days |
| Housekeeping | `config`, `rate_events`, `presence`, `announcements` | For good, 1 hour, 1 hour, 5 minutes |

- `demo` is one endless match id. Each game inside it is a `fixture`, so `seq` keeps rising across games.
- Each ball stores the score after it, so any moment can be shown without adding up.
- One prediction per fan per over is a unique constraint. The lock check holds the same match row as the ball, so a prediction can't slip in as the over starts.
- Row level security is on with no policies, and only the server connects. Supabase's public API can't read these tables. The server logs in as `krikbuzz_app`, which can use these tables and nothing else in the project.

## Choices and what they cost

| Choice | Why | Cost |
|---|---|---|
| Game rules in Postgres | Atomic, and runs with no server | PL/pgSQL is harder to read and test than TypeScript. Tests run it in a real Postgres |
| WebSockets on Vercel functions | One deploy, no extra service | Vercel closes a socket after 5 minutes on the free plan. Clients reconnect with `since`, so nobody notices |
| Postgres `NOTIFY` by default | No extra service | One listening connection per instance, and at most 15 of them. The other instances read the announcements, up to half a second later. Redis takes over with `REDIS_URL`: one instance relays, the rest only use Redis |
| AI lines arrive after the ball | The feed never waits | Commentary can change a few seconds later |
| Tokens last 7 days, roles are read from the database each time | Removing an admin works at once | One small query per signed-in request |
| Hidden tabs disconnect after 2 minutes | Saves compute | A returning tab takes a moment to catch up |

## What breaks first at 100,000 fans?

Measured on one laptop process: 3,000 fans got in within 0.7 seconds, and the slowest of them had each ball 54 ms after it was bowled. That is without a real network in between.

1. **Sending, not bowling.** One ball becomes 100,000 messages every 2.5 seconds, 40,000 a second. A ball is about 800 bytes, so that is some 32 MB every second. Each ball is turned into text once and shared, but this still needs dozens of instances.
2. **Listeners on Postgres.** Each instance holds one session connection to hear about balls, and Supabase's free plan [pools 15](https://supabase.com/docs/guides/platform/compute-and-disk). The others read the announcements twice a second, which is fine for dozens of instances and too many queries for hundreds. Redis pub/sub removes this limit, because then only one instance listens to Postgres.
3. **Everyone reconnecting at once.** If an instance dies, thousands of fans ask for missed balls together. They are placed and served from memory without a database query, and clients wait a random time before retrying.
4. **Leaderboard and snapshots.** Every fan refetching after an over is a stampede. A copy cached for one second at the edge fixes it.
5. **Chat.** 100,000 people in one room can't be read by anyone. It would need rooms, or sampling.

After that I would move the sockets off functions to long-lived servers or a managed WebSocket service, because paying for every connected minute stops making sense. The database would stay as it is: it writes one ball every 2.5 seconds however many are watching.

## Tests

- **Unit:** cricket arithmetic, the AI guards, moderation, the browser's scorecard against the server's, and what the browser does when its connection dies.
- **Integration:** the engine and the scoring desk in Postgres itself (PGlite runs it inside the test), the browser's rules against the database's, 50 fans across two instances, joining mid-burst and lost notifications. On GitHub also a real Postgres 17 server and Redis failover.
- **Contract:** each required endpoint and rule, including ten simultaneous predictions and eight simultaneous messages.
- **Live:** `npm run verify -- <url>` checks the brief line by line on a running site. `npm run load -- <url>` connects 50 fans and measures delivery time and order.
