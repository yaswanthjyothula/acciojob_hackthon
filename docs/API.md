# API reference

The same reference, with a **Run** button on the safe calls, is at `/docs` on the site. Every example here uses the demo match, which never stops.

- Everything except the socket starts with `/api`. Bodies are JSON, up to 64 kB.
- Send a login as `Authorization: Bearer <token>`. An API key made in Studio, `kb_...`, goes in the same header.
- An error is `{ "error": "A sentence for people", "code": "locked" }`. `code` is only there when a program may want to act on it.

| Status | Means |
|---|---|
| 400 | Something in the request is missing or isn't allowed. The sentence says what |
| 401 | No login, a wrong password, or a token that has ended |
| 403 | Logged in, but not allowed. Also a muted fan, with code `muted` |
| 404 | There is nothing at this address |
| 409 | Too late or already done: `locked`, `duplicate`, or `stale` when somebody else scored first |
| 422 | Moderation stopped a message, with code `abusive` |
| 429 | Too many. `retryAfterMs` and the `Retry-After` header say how long to wait |

## The live feed

```
WS /ws?matchId=<id>&since=<seq>
```

`since` is the last `seq` you have. You get every ball after it, oldest first, and then live ones as they are bowled. There is never a gap and never a repeat, so that one number is all you need to remember.

| `since` | You get |
|---|---|
| A number | Every ball after it, then live ones |
| `0` | The match being played now, from its first ball, then live ones |
| Left out | Live balls only |

```js
let seq = 0;
function connect() {
  const ws = new WebSocket(`wss://your-app.vercel.app/ws?matchId=demo&since=${seq}`);
  ws.onmessage = ({ data }) => {
    const m = JSON.parse(data);
    if (m.type === "ball") console.log((seq = m.seq), m.overText, m.commentary);
  };
  ws.onclose = () => setTimeout(connect, 1000);
}
connect();
```

What arrives, by `type`:

| `type` | When | Holds |
|---|---|---|
| `hello` | First, always | `seq` now, and `replaying`: how many missed balls follow |
| `ball` | A delivery | See below |
| `undo` | The scorer took one back. It has a `seq` of its own | `undoes`: the `seq` of that ball, and the `score` without it |
| `live` | The missed balls are done | `seq` |
| `commentary` | The AI wrote better lines | `items: [{ seq, text }]` |
| `edit` | The scorer added detail to a ball. The score is the same | `ball` |
| `over`, `innings` | One has ended | Its runs and bucket, or the result |
| `summary` | An innings has its summary | `headline`, three `highlights` |
| `chat`, `chat-hidden` | A message was sent, or removed by a moderator | `message`, or `id` |
| `match` | The toss, a new bowler or rain. Fetch the match again | |
| `presence`, `cheer` | Once a second at most, when they change | `fans`, or `n` |
| `pong` | You sent `{"type":"ping"}` | |

A ball:

```json
{
  "type": "ball",
  "seq": 433,
  "matchId": "demo",
  "innings": 2,
  "over": 12,
  "ball": 3,
  "overText": "11.3",
  "legal": true,
  "runs": 0,
  "runsBat": 0,
  "extras": 0,
  "extraType": null,
  "isWicket": false,
  "batter": { "id": "che-6", "name": "Hari Guindy", "runs": 18, "balls": 7 },
  "bowler": { "id": "kol-11", "name": "Mainak Garia", "wickets": 1, "runs": 7 },
  "score": { "runs": 110, "wickets": 4, "legalBalls": 69, "overs": "11.3", "runRate": 9.57, "target": 194 },
  "speed": 138,
  "length": "yorker",
  "shot": { "angle": 79, "distance": 5 },
  "commentary": "Hari Guindy defends. No run.",
  "commentarySource": "auto",
  "bowledAt": "2026-12-27T05:12:41.782+00:00"
}
```

`score` is the score after this ball, so you never have to add up. `over` counts from 1. `commentarySource` is `auto`, `ai` or `scorer`.

The server closes the socket with 4404 when there is no such match. Any other close means: come back with your last `seq`.

## Reading a match

None of these need a login.

| Call | Gives |
|---|---|
| `GET /api/health` | `{ "status": "ok" }` |
| `GET /api/matches` | `{ matches, results }`, everything on the public list. The first match is always the demo |
| `GET /api/matches/:id` | `{ match, innings, balls, squads }`, everything about one match |
| `GET /api/matches/:id/balls?since=<seq>` | `{ balls }`, every ball after `seq` |
| `GET /api/matches/:id/leaderboard` | `{ leaderboard }`. Add `?scope=match` for this match alone |
| `GET /api/matches/:id/chat` | `{ messages }`, the last 50 |
| `GET /api/matches/:id/scorecard.csv` | Both scorecards as a spreadsheet |
| `GET /api/matches/calendar.ics` | Upcoming matches, for a calendar app |
| `GET /api/site/league` | The demo's league: `{ season, played, of, table, champion, results }`. A season is 12 matches, about two hours |
| `GET /api/matches/:id/results/:fixture` | A finished match of the demo, in the same shape as `GET /api/matches/:id`. Its balls stay for 36 hours, its scorecard for 7 days, its result for good |
| `GET /api/site/status` | What the status page shows |

## Joining in

| Call | Send | Gives |
|---|---|---|
| `POST /api/matches/:id/predictions` | `{ "innings": 1, "over": 7, "bucket": "6-10" }` | 201. `bucket` is `0-5`, `6-10` or `11+` |
| `GET /api/matches/:id/predictions` | | `{ predictions }`, your own |
| `POST /api/matches/:id/chat` | `{ "text": "What a catch!" }` | 201. Up to 280 characters, 5 messages in 10 seconds |
| `POST /api/matches/:id/ask` | `{ "question": "Who is the top scorer?" }` | `{ answer, refused, grounded, source }`. No login needed, 12 a minute |
| `POST /api/matches/:id/simulate` | `{ "balls": 1 }` | `{ bowled, seq }`. Admins only, 1 to 12 balls |
| `GET /api/push/key`, `POST /api/matches/:id/push`, `DELETE /api/matches/:id/push` | A browser's push subscription | Wicket alerts for the match being played |

A prediction is worth 10 points in the right bucket and 3 in the one next to it. It locks when the over's first ball is bowled.

```sh
curl -X POST https://your-app.vercel.app/api/matches/demo/ask \
  -H "content-type: application/json" \
  -d '{"question":"Who is the top scorer?"}'
```

## Accounts

| Call | Send | Gives |
|---|---|---|
| `POST /api/auth/signup` | `{ "email", "password", "name" }` | 201 `{ token, user }`. The password needs 6 characters. A `role` is ignored |
| `POST /api/auth/login` | `{ "email", "password" }` | `{ token, user }`. With two-step login the first try gives 401 `two_factor`. Send it again with `code` |
| `POST /api/auth/reset` | `{ "token", "password" }`, with the token from a reset link | `{ token, user }` |
| `GET /api/me` | | `{ user, stats, predictions, security }` |
| `PATCH /api/me` | `{ "name" }` | `{ token, user }` |
| `POST /api/me/password` | `{ "current", "password" }` | `{ token, user }`. Every older token ends |
| `DELETE /api/me` | `{ "password" }` | Deletes the account with its predictions, messages, teams and private matches. A match that has started and is on the public page stays, without the name |

A token lasts 7 days. Your role is read from the database on every call, so losing it takes effect at once.

## Scoring from your own software

| Call | Who | Does |
|---|---|---|
| `POST /api/studio/practice` | Any account | Starts a practice match. `{ "home": "hyd", "away": "mum", "overs": 5 }` |
| `POST /api/studio/matches` | Any account | Creates a real match between two of your teams. `"listed": true` asks for a place on the Matches page |
| `POST /api/studio/matches/:id/listing` | Its creator, or an admin | `{ "listed": true }` asks for that place. From an admin it is granted at once. `false` takes the match off |
| `GET /api/studio/matches/:id` | Its scorers | The desk: who bats, who may bowl, this over, the log |
| `POST /api/studio/matches/:id/score` | Its scorers | Plays 1 to 60 actions in order |
| `PATCH /api/studio/matches/:id/balls/:seq` | Its scorers | Adds direction, speed, length or your own commentary to a ball |
| `PATCH /api/studio/matches/:id` | Its creator | Changes `title`, `venue`, `startsAt`, `overs` (before the start) or `bowlerLimit`. `{ "archived": true }` takes the match off every list, and `POST …/restore` brings it back |
| `DELETE /api/studio/matches/:id` | Its creator | Deletes an archived match for good, with every ball in it |
| `GET /api/studio/matches/:id/export?format=csv` | Its scorers | Every ball that stands. Or `json` |

One action:

```json
{ "id": "0b9c5c1e-…", "after": 41, "kind": "ball", "ball": { "bat": 4 } }
```

- `id` is a UUID you make. Sending the same one twice counts once, so retrying is always safe.
- `after` is the last `seq` you had seen. If somebody scored since, you get 409 `stale` and nothing is added.
- `kind` is `ball`, `undo`, `bowler`, `batter`, `swap`, `toss`, `start`, `close`, `reopen`, `revise` or `abandon`.
- A list stops at the first action the laws of cricket don't allow. The answer says which ones went in.

## Webhooks

Add one in Studio, Connections. It is called for the events you choose: a wicket, the end of an over or an innings, a result. Slack and Discord addresses get a message they can show. Anything else gets JSON, signed:

```
Krikbuzz-Signature: t=1798300800,v1=<HMAC-SHA256 of "t.body" with your secret>
```

Check `v1`, and refuse a `t` more than five minutes old. A call that fails is tried again after 1, 5, 30, 120, 360 and 720 minutes. The address must be `https` and public.
