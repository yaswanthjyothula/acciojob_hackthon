# Folder map

Every folder answers one question: **who is it for?** Fans, the people who score, or everybody.
The website (`src/`) and the server (`server/`) use the same names, so the code behind a screen is always one step away.

```
krikbuzz-live/
├── api/server.ts              Vercel's way in. It starts the server below, and tells the database where the site is.
│
├── server/                    THE BACKEND (Node, Express, ws)
│   ├── index.ts               Puts Express and the WebSocket server on one port
│   ├── app.ts                 The HTTP API: shared rules, then the routes of each audience
│   ├── core/                  Used by everything: database, accounts, errors, rate limits, checks on what a request sends
│   ├── realtime/              Every ball to every fan, in order. Works over Postgres or Redis
│   ├── ai/                    Commentary, "Ask the match", moderation, summaries, and the checks on all four
│   ├── fan/                   Routes for fans: matches, balls, predictions, chat, ask, alerts, their account
│   ├── studio/                Routes for organisers, scorers and the owner: matches, teams, people, data, health
│   └── site/                  Routes for the public pages: the league, status, requests, email choices, API keys, webhooks
│
├── shared/                    Rules that must be identical in the browser and on the server
│   ├── types.ts               The shape of a ball, a match, a scorecard and every live message
│   ├── cricket.ts             Overs, run rate, run ranges, and a second count of the scorecard for tests
│   ├── desk.ts                The laws of cricket, so the scoring desk can work with no signal
│   ├── apply.ts               Adds one ball to a scorecard
│   ├── roster.ts              Reads a pasted team sheet
│   └── studio.ts, site.ts     What Studio and the public pages receive
│
├── db/migrations/             The database, in the order it is built. 003_scoring.sql holds the laws of cricket
│
├── src/                       THE WEBSITE (React, Vite, three.js)
│   ├── main.tsx               Starts the app
│   ├── app/                   Which address opens which page, and each page's title and description
│   ├── lib/                   Talking to the server, following a live match, kit colours, device features
│   ├── ui/                    Small pieces every page shares: buttons, dialogs, ball marks, icons
│   ├── three/                 The 3D ground that replays each ball
│   ├── site/                  PUBLIC PAGES
│   │   ├── layout/            Navbar, Footer, SiteLayout, LegalLayout, DocsLayout, CardLayout
│   │   ├── content/           The words, kept apart from the layout: solutions, integrations, docs, legal, changelog
│   │   └── pages/             One file per page. home/ is a folder because it has the 3D stage and the nets game
│   ├── fan/                   FOR FANS: the match centre, its parts, and their own account page
│   ├── studio/                FOR ORGANISERS, SCORERS AND THE OWNER: the scoring desk (desk/) and the control-room pages
│   └── styles/                tokens (colours, type), base, then one file per area
│
├── vite/                      The build: an HTML file for each page, and the offline file list
│
├── scripts/                   npm run dev, verify (the brief, line by line), load (50 fans) and secrets (for the live site)
├── tests/                     unit/ (rules), integration/ (real Postgres, real sockets), contract/ (the required API)
└── docs/                      This map, the API, the guide for scorers, going live, and the build plan
```

## Every page

| Address | File | Who sees it |
|---|---|---|
| `/` | `src/site/pages/home/Home.tsx` | Everyone |
| `/matches` | `src/site/pages/Matches.tsx` + `src/site/parts/MatchCard.tsx` | Everyone. Every public match, the league table and the latest results |
| `/features` | `src/site/pages/Features.tsx` | Everyone |
| `/solutions/agencies`, `/solutions/developers`, `/solutions/clubs` | `src/site/pages/Solution.tsx` + `content/solutions.ts` | Everyone |
| `/integrations`, `/integrations/:tool` | `src/site/pages/Integrations.tsx`, `Integration.tsx` + `content/integrations.ts` | Everyone |
| `/docs` | `src/site/pages/Docs.tsx` + `content/endpoints.ts`, `content/samples.ts` | Everyone |
| `/changelog` | `src/site/pages/Changelog.tsx` + `content/changelog.ts` | Everyone |
| `/security` | `src/site/pages/Security.tsx` | Everyone |
| `/status` | `src/site/pages/Status.tsx` | Everyone |
| `/about` | `src/site/pages/About.tsx` | Everyone |
| `/privacy`, `/terms`, `/acceptable-use`, `/dpa`, `/subprocessors` | `src/site/pages/Legal.tsx` + `content/legal/` | Everyone |
| `/signup`, `/login` | `src/site/pages/SignIn.tsx` + `src/ui/DemoLogins.tsx` | Everyone. The demo logins stand beside the form |
| `/reset-password` | `src/site/pages/ResetPassword.tsx` | Everyone |
| `/support` | `src/site/pages/Support.tsx` | Everyone |
| `/unsubscribe` | `src/site/pages/Unsubscribe.tsx` | Everyone |
| `/not-found`, and any wrong address | `src/site/pages/NotFound.tsx` | Everyone |
| `/match/:id` | `src/fan/match/Match.tsx` | Everyone. The demo is `/match/demo`, and `/demo` leads to it |
| `/match/:id/:fixture` | `src/fan/match/Result.tsx` | Everyone. The scorecard of one finished match of the demo |
| `/overlay/:id` | `src/fan/overlay/Overlay.tsx` | Anyone with the link. It goes on top of a video stream |
| `/me` | `src/fan/account/Me.tsx` | Signed-in fans |
| `/studio` and everything under it | `src/studio/Studio.tsx` | Anyone signed in, for their own teams and matches. Admins and the owner see more |
| `/studio/match/:id` | `src/studio/desk/Desk.tsx` | That match's scorers |
