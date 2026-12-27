import type { IconName } from "../../ui/icons.tsx";

/** One entry per /solutions/:slug. Add another object and its page, menu link and sitemap line appear. */
export interface Solution {
  slug: string;
  name: string;
  who: string;
  icon: IconName;
  about: string;
  headline: string;
  intro: string;
  pain: string;
  benefits: { icon: IconName; title: string; text: string }[];
  /** What a match day looks like for this reader, in order. */
  day: { when: string; what: string }[];
  /** Names of entries in measured.ts, so every number on the site has one source. */
  metrics: string[];
  cta: { label: string; href: string };
}

export const SOLUTIONS: Solution[] = [
  {
    slug: "clubs",
    name: "Clubs and colleges",
    who: "You run the match, the tea and the score",
    icon: "shirt",
    about: "Score your club or college matches from a phone and give every parent and player a live link.",
    headline: "Your Sunday match, live on every phone in the family group",
    intro:
      "One person taps the score. Everyone else gets a proper match centre: live commentary, a scorecard that is always right, and a link that works for the people who couldn't come.",
    pain: "Today the score lives in one paper book, and the group chat hears about the wicket two overs later.",
    benefits: [
      {
        icon: "card",
        title: "One tap a ball",
        text: "Runs are one tap. A wicket asks only what it needs. After six legal balls the pad turns into the list of bowlers who may bowl next.",
      },
      {
        icon: "bolt",
        title: "No signal, no problem",
        text: "The desk knows the laws of cricket itself, so it keeps scoring with no network and sends everything in order when the signal returns.",
      },
      {
        icon: "undo",
        title: "Mistakes are easy to fix",
        text: "Undo a ball and every fan's screen corrects itself. The correction is recorded, so nobody argues about the book.",
      },
      {
        icon: "archive",
        title: "Every match is kept",
        text: "Scorecards stay for good, and any match downloads as a spreadsheet.",
      },
    ],
    day: [
      {
        when: "The night before",
        what: "Paste the team list from your group chat. Numbers, roles and brackets are all understood.",
      },
      { when: "At the toss", what: "Pick who won it, choose the openers, and share the link." },
      { when: "During play", what: "Tap each ball. Add where it went if you have a second; fans see the shot in 3D." },
      { when: "At the break", what: "The summary writes itself from your scorecard, with three highlights." },
    ],
    metrics: ["tap", "reach", "kept"],
    cta: { label: "Start scoring", href: "/signup" },
  },
  {
    slug: "agencies",
    name: "Sports and event agencies",
    who: "You run tournaments for clients",
    icon: "trophy",
    about: "Run a client's cricket tournament with live scoring, a branded match centre and a stream overlay.",
    headline: "Give your client's tournament a broadcast feel, without a broadcast crew",
    intro:
      "Corporate leagues, brand cups and college fests need more than a spreadsheet. Set up both teams in their own colours, hand scoring to someone on the ground, and put the score on the stream.",
    pain: "Live scoring usually means a specialist crew, or an intern updating a slide.",
    benefits: [
      {
        icon: "shirt",
        title: "Their colours, everywhere",
        text: "Set a team's colour once. The match page, the scoreboard, the 3D ground and even the phone's address bar wear it whenever that team bats.",
      },
      {
        icon: "users",
        title: "Scorers see one match",
        text: "Add a scorer by email. They can score the match you gave them and open nothing else.",
      },
      {
        icon: "live",
        title: "Score on the stream",
        text: "Paste one link into OBS and the live score sits on top of your YouTube stream.",
      },
      {
        icon: "list",
        title: "Proof for the client",
        text: "Every change is logged with a name and a time. Export balls, scorecards and audience numbers for the report.",
      },
    ],
    day: [
      { when: "A week before", what: "Create the teams and fixtures. Send the client their match links." },
      { when: "Morning", what: "Give each ground its scorer. They only need their own phone." },
      { when: "All day", what: "Watch every match, its audience and its scorer from one overview." },
      { when: "Afterwards", what: "Download the results, or have them sent to Slack or a sheet as they happen." },
    ],
    metrics: ["reach", "fans", "missed"],
    cta: { label: "Watch the demo", href: "/match/demo" },
  },
  {
    slug: "developers",
    name: "Developers",
    who: "You want the feed, not the page",
    icon: "hook",
    about: "A live cricket feed over WebSocket with sequence numbers, gap-free replay, webhooks and a plain JSON API.",
    headline: "A live ball feed that never loses its place",
    intro:
      "Every delivery carries a sequence number. Drop the connection, come back with the last number you saw, and you get exactly the balls you missed, in order, before the next live one.",
    pain: "Most live feeds leave reconnects to you: guess what you missed, refetch it, and hope nothing arrived in between.",
    benefits: [
      {
        icon: "live",
        title: "One socket, one promise",
        text: "Balls arrive in order, none missing, none repeated, with replay before live. Corrections are events too, with their own number.",
      },
      {
        icon: "hook",
        title: "Webhooks that can't get lost",
        text: "Each event is written in the same transaction as the ball, signed, and retried until your server answers.",
      },
      {
        icon: "key",
        title: "Keys you can take back",
        text: "Create a key for each program. See when it was last used and revoke it in one tap.",
      },
      {
        icon: "database",
        title: "Plain JSON",
        text: "No SDK to learn. The examples in the docs are curl and a few lines of JavaScript, and they run against the live demo.",
      },
    ],
    day: [
      { when: "Minute one", what: "Open the demo feed in your terminal. No key needed." },
      { when: "Minute five", what: "Save the last sequence number and reconnect with it." },
      { when: "Minute ten", what: "Add a webhook for wickets and check its signature." },
      { when: "Same day", what: "Create a key and score a match from your own app." },
    ],
    metrics: ["beat", "missed", "fans"],
    cta: { label: "Read the docs", href: "/docs" },
  },
];
