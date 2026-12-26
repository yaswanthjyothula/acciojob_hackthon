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

## How a reconnecting fan gets missed balls

1. The browser remembers the last `seq` it showed, and reconnects with `?since=<seq>`.
2. The hub marks the new socket as "catching up". Live balls aren't sent to it yet.
3. It sends everything after `seq`: from memory if the last 1,000 balls cover it, otherwise from the database in pages.
4. In one step that nothing can interrupt, it sends whatever arrived meanwhile and marks the socket live.

Balls bowled during the replay therefore arrive once, in order, after the missed ones. The server tracks each socket's last `seq` and only sends the next number. The browser checks as well: if it sees a gap, it reconnects from the last good ball.

This depends on sequence numbers having no gaps. A Postgres `SEQUENCE` skips numbers after a rollback and can commit out of order, so the counter is a column on the match row, raised under its lock.

Notifications can be lost. Every instance also compares its last ball with the database once a second, and fetches whatever it lacks.

## How the AI is kept honest

A model never sees a question and a pile of data together with the job of working out an answer.

| Feature | The model may | Code does | If the check fails |
|---|---|---|---|
| Ask the match | Pick from 20 fixed lookups, and join their sentences | Runs the lookups and writes every number | The plain sentences are shown |
| Commentary | Word one ball's facts | Rejects any number, player or event that isn't in that ball | The built-in line stays |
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
  balls { text match_id PK }
  balls { bigint seq PK }
  balls { int score_runs "the score after this ball" }
  predictions { text bucket "0-5, 6-10 or 11+" }
  predictions { int over_no "unique per fan" }
```

- `demo` is one endless match id. Each game inside it is a `fixture`, so `seq` keeps rising across games.
- Each ball stores the score after it, so any moment can be shown without adding up.
- One prediction per fan per over is a unique constraint. The lock check holds the same match row as the ball, so a prediction can't slip in as the over starts.
- Row level security is on with no policies, and only the server connects. Supabase's public API can't read these tables.

## Choices and what they cost

| Choice | Why | Cost |
|---|---|---|
| Game rules in Postgres | Atomic, and runs with no server | PL/pgSQL is harder to read and test than TypeScript. Tests run it in a real Postgres |
| WebSockets on Vercel functions | One deploy, no extra service | Vercel closes a socket after 5 minutes on the free plan. Clients reconnect with `since`, so nobody notices |
| Postgres `NOTIFY` by default | No extra service | One listening connection per instance. Redis takes over with `REDIS_URL`: one instance relays, the rest only use Redis |
| AI lines arrive after the ball | The feed never waits | Commentary can change a few seconds later |
| Tokens last 7 days, roles are read from the database each time | Removing an admin works at once | One small query per signed-in request |
| Hidden tabs disconnect after 2 minutes | Saves compute | A returning tab takes a moment to catch up |

## What breaks first at 100,000 fans

1. **Sending, not bowling.** One ball becomes 100,000 messages every 2.5 seconds, about 40,000 a second. Each ball is turned into text once and shared, but one instance can still only serve a few thousand sockets, so this needs dozens of them.
2. **Listeners on Postgres.** Dozens of instances each holding a connection would use up the database's limit of 60. Redis pub/sub removes this: only one instance listens to Postgres.
3. **Everyone reconnecting at once.** If an instance dies, thousands of fans ask for missed balls together. Most are served from memory, and clients wait a random time before retrying. A shared cache of recent balls in Redis would come next.
4. **Leaderboard and snapshots.** Every fan refetching after an over is a stampede. A copy cached for one second at the edge fixes it.
5. **Chat.** 100,000 people in one room can't be read by anyone. It would need rooms, or sampling.

After that I would move the sockets off functions to long-lived servers or a managed WebSocket service, because paying for every connected minute stops making sense. The database would stay as it is: it writes one ball every 2.5 seconds however many are watching.

## Tests

- **Unit:** cricket arithmetic, the AI guards, moderation, and the browser's scorecard against the server's.
- **Integration:** the engine in a real Postgres, 50 fans across two instances, joining mid-burst, lost notifications, and Redis failover in CI.
- **Contract:** each required endpoint and rule, including ten simultaneous predictions and eight simultaneous messages.
- **Load:** `npm run load -- <url>` measures delivery time and order on the live link.
