/** The API reference. `run` marks a call that is safe to try from the page, against the demo match. */
export interface Endpoint {
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  path: string;
  who: "Anyone" | "Any account" | "Scorer" | "Admin";
  about: string;
  send?: string;
  reply?: string;
  notes?: string[];
  run?: { path: string; body?: object };
}
export interface EndpointGroup {
  id: string;
  title: string;
  about: string;
  list: Endpoint[];
}

export const ENDPOINTS: EndpointGroup[] = [
  {
    id: "read-a-match",
    title: "Reading a match",
    about: "None of these need a login.",
    list: [
      {
        method: "GET",
        path: "/api/matches",
        who: "Anyone",
        about: "Every match on the public list. The first is always the demo.",
        reply: `{ "matches": [...], "results": [...] }`,
        run: { path: "/matches" },
      },
      {
        method: "GET",
        path: "/api/matches/:id",
        who: "Anyone",
        about: "One match in full: the score, both scorecards, both squads and every ball so far.",
        reply: `{ "match": {...}, "innings": [...], "balls": [...], "squads": {...} }`,
        run: { path: "/matches/demo" },
      },
      {
        method: "GET",
        path: "/api/matches/:id/balls?since=<seq>",
        who: "Anyone",
        about: "Every ball after that number, oldest first. since=0 gives the match from its first ball.",
        reply: `{ "balls": [...] }`,
        notes: ["400 when since isn't a whole number."],
        run: { path: "/matches/demo/balls?since={last-3}" },
      },
      {
        method: "GET",
        path: "/api/matches/:id/leaderboard",
        who: "Anyone",
        about: "Points from predictions. Add ?scope=match for this match alone.",
        reply: `{ "leaderboard": [{ "rank": 1, "name": "Asha", "points": 43, ... }] }`,
        run: { path: "/matches/demo/leaderboard" },
      },
      {
        method: "GET",
        path: "/api/matches/:id/chat",
        who: "Anyone",
        about: "The last 50 messages.",
        reply: `{ "messages": [...] }`,
        run: { path: "/matches/demo/chat" },
      },
      {
        method: "GET",
        path: "/api/matches/:id/scorecard.csv",
        who: "Anyone",
        about: "Both scorecards as a spreadsheet.",
      },
      {
        method: "GET",
        path: "/api/matches/calendar.ics",
        who: "Anyone",
        about: "Upcoming matches, for a calendar app to subscribe to.",
      },
      {
        method: "GET",
        path: "/api/site/league",
        who: "Anyone",
        about: "The demo's league: the points table, the last champions and the latest results.",
        reply: `{ "season": 4, "played": 7, "of": 12, "table": [...], "champion": {...}, "results": [...] }`,
        notes: ["A season is 12 matches, about two hours. Each side meets every other side twice."],
        run: { path: "/site/league" },
      },
      {
        method: "GET",
        path: "/api/matches/:id/results/:fixture",
        who: "Anyone",
        about: "A finished match of the demo. fixture is the number in its result on the league.",
        reply: `{ "match": {...}, "innings": [...], "balls": [...], "squads": {...} }`,
        notes: ["Its balls stay for 36 hours and its scorecard for 7 days. The result stays for good."],
      },
    ],
  },
  {
    id: "join-in",
    title: "Joining in",
    about: "What a fan can do during a match.",
    list: [
      {
        method: "POST",
        path: "/api/matches/:id/predictions",
        who: "Any account",
        about: "Call the runs in an over that hasn't started.",
        send: `{ "innings": 1, "over": 7, "bucket": "6-10" }`,
        reply: `{ "prediction": { "innings": 1, "over": 7, "bucket": "6-10", "status": "open", "points": 0 } }`,
        notes: [
          "bucket is 0-5, 6-10 or 11+.",
          "409 with code locked once the first ball of that over is bowled.",
          "409 with code duplicate for a second call on the same over.",
        ],
      },
      {
        method: "GET",
        path: "/api/matches/:id/predictions",
        who: "Any account",
        about: "Your own calls and what they scored.",
        reply: `{ "predictions": [...] }`,
      },
      {
        method: "POST",
        path: "/api/matches/:id/chat",
        who: "Any account",
        about: "Send a message to everyone watching.",
        send: `{ "text": "What a catch!" }`,
        reply: `{ "message": {...} }`,
        notes: ["Up to 280 characters.", "422 when moderation stops it.", "429 after 5 messages in 10 seconds."],
      },
      {
        method: "POST",
        path: "/api/matches/:id/ask",
        who: "Anyone",
        about: "Ask about this match in plain words. The answer comes only from its stored balls.",
        send: `{ "question": "Who is the top scorer?" }`,
        reply: `{ "answer": "...", "refused": false, "grounded": true, "source": "ai" }`,
        notes: ["refused is true when the scorebook can't answer.", "Up to 300 characters, 12 questions a minute."],
        run: { path: "/matches/demo/ask", body: { question: "Who is the top scorer?" } },
      },
    ],
  },
  {
    id: "accounts",
    title: "Accounts",
    about: "Signing up, logging in and your own details.",
    list: [
      {
        method: "POST",
        path: "/api/auth/signup",
        who: "Anyone",
        about: "Make an account. It can call overs, chat, and run its own matches.",
        send: `{ "email": "asha@example.com", "password": "...", "name": "Asha" }`,
        reply: `{ "token": "...", "user": { "id": "...", "name": "Asha", "role": "fan", ... } }`,
        notes: ["A role in the request is ignored. Everyone starts as a fan."],
      },
      {
        method: "POST",
        path: "/api/auth/login",
        who: "Anyone",
        about: "Get a token.",
        send: `{ "email": "asha@example.com", "password": "..." }`,
        reply: `{ "token": "...", "user": {...} }`,
        notes: ["401 with code two_factor when the account uses two-step login. Send the same body again with a code."],
      },
      {
        method: "GET",
        path: "/api/me",
        who: "Any account",
        about: "Who this token belongs to, with their points and calls.",
        reply: `{ "user": {...}, "stats": {...}, "predictions": [...], "security": {...} }`,
      },
      {
        method: "PATCH",
        path: "/api/me",
        who: "Any account",
        about: "Change your name.",
        send: `{ "name": "Asha R" }`,
      },
      {
        method: "DELETE",
        path: "/api/me",
        who: "Any account",
        about: "Delete the account with its predictions, messages, teams and private matches. This can't be undone.",
        send: `{ "password": "..." }`,
      },
    ],
  },
  {
    id: "scoring",
    title: "Scoring",
    about: "What the desk in Studio uses. An API key works for all of these.",
    list: [
      {
        method: "POST",
        path: "/api/studio/practice",
        who: "Any account",
        about: "Start a practice match with the toss done and the openers in.",
        send: `{ "home": "hyd", "away": "mum", "overs": 5 }`,
        reply: `{ "id": "hym-mum-4f9a1c" }`,
      },
      {
        method: "POST",
        path: "/api/studio/matches",
        who: "Any account",
        about: "Create a real match. Its page is /match/<id>, for whoever has the link.",
        send: `{ "title": "Semi-final", "home": "hyd", "away": "mum", "overs": 20, "startsAt": "2027-01-10T09:30:00+05:30", "listed": true }`,
        reply: `{ "id": "..." }`,
        notes: [
          "home and away are ids of your own teams, or hyd, mum, che and kol.",
          "listed asks for a place on the Matches page. An admin has a look first.",
        ],
      },
      {
        method: "POST",
        path: "/api/studio/matches/:id/listing",
        who: "Any account",
        about: "Ask for a place on the Matches page, or take your match off it.",
        send: `{ "listed": true }`,
        reply: `{ "listing": "asked" }`,
        notes: ["listing is link, asked or public. An admin's request makes it public at once."],
      },
      {
        method: "GET",
        path: "/api/studio/matches/:id",
        who: "Scorer",
        about: "The desk: who is batting, who may bowl next, this over and the log.",
        reply: `{ "desk": {...}, "can": { "score": true, "manage": true }, "scorers": [...] }`,
      },
      {
        method: "POST",
        path: "/api/studio/matches/:id/score",
        who: "Scorer",
        about: "Play up to 60 actions in order. It stops at the first one the laws don't allow.",
        send: `{ "actions": [{ "id": "<uuid>", "after": 0, "kind": "ball", "ball": { "bat": 4 } }] }`,
        reply: `{ "desk": {...}, "done": ["<uuid>"] }`,
        notes: [
          "kind is ball, undo, bowler, batter, swap, toss, start, close, reopen, revise or abandon.",
          "after is the last seq you had seen. 409 with code stale means someone else scored first.",
          "Sending the same id again is safe. It counts once.",
        ],
      },
      {
        method: "PATCH",
        path: "/api/studio/matches/:id/balls/:seq",
        who: "Scorer",
        about: "Add where a ball went, how fast it was, or your own commentary. The runs stay the same.",
        send: `{ "angle": 215, "distance": 68, "speed": 128, "length": "full" }`,
      },
      {
        method: "GET",
        path: "/api/studio/matches/:id/export",
        who: "Scorer",
        about: "Every ball that stands. Add ?format=json for JSON instead of CSV.",
      },
      {
        method: "POST",
        path: "/api/matches/:id/simulate",
        who: "Admin",
        about: "Bowl up to 12 extra balls in the demo at once.",
        send: `{ "balls": 1 }`,
        reply: `{ "bowled": 1, "seq": 18232 }`,
      },
    ],
  },
  {
    id: "service",
    title: "The service itself",
    about: "For your own monitoring.",
    list: [
      {
        method: "GET",
        path: "/api/health",
        who: "Anyone",
        about: "Answers when the API is up.",
        reply: `{ "status": "ok" }`,
        run: { path: "/health" },
      },
      {
        method: "GET",
        path: "/api/site/status",
        who: "Anyone",
        about: "What the status page shows: each part, the last 60 days, and past incidents.",
        run: { path: "/site/status" },
      },
    ],
  },
];
