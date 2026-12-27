import { SIGNATURE_SAMPLE } from "./samples.ts";

/** One entry per /integrations/:tool. Everything listed here works today. */
export type Category = "Chat" | "Automation" | "Broadcast" | "Data" | "Developer";
export const CATEGORIES: Category[] = ["Chat", "Automation", "Broadcast", "Data", "Developer"];
export interface Integration {
  slug: string;
  name: string;
  category: Category;
  colour: string;
  short: string;
  about: string;
  intro: string;
  triggers: { name: string; text: string }[];
  actions: { name: string; text: string }[];
  steps: { title: string; text: string; code?: string }[];
  note?: string;
  /** Offered at the end of the other pages. */
  suggest?: boolean;
}

const EVENTS = [
  { name: "Wicket", text: "Who is out, how, and the score." },
  { name: "Over finished", text: "Runs in the over and the score." },
  { name: "Innings finished", text: "The total, and the target if there is a chase." },
  { name: "Match finished", text: "The result." },
];

const STUDIO = "In Studio, open Connections";

export const INTEGRATIONS: Integration[] = [
  {
    slug: "slack",
    name: "Slack",
    category: "Chat",
    colour: "#ecb22e",
    short: "SL",
    suggest: true,
    about: "Post wickets, overs and results to a Slack channel as they happen.",
    intro:
      "Put your company league in the channel people already have open. Each update is one short line with a link to the match.",
    triggers: EVENTS,
    actions: [{ name: "Post to a channel", text: "One message for each event you choose, with the score and a link." }],
    steps: [
      {
        title: "Make a Slack webhook",
        text: "In Slack, create an app, turn on Incoming Webhooks and add one to your channel. Slack gives you an address that starts with https://hooks.slack.com.",
      },
      {
        title: "Paste it into Studio",
        text: `${STUDIO}, choose Slack, paste the address and pick a match and the events you want.`,
      },
      {
        title: "Send a test",
        text: "Press Send a test. The message should reach your channel within a second or two.",
      },
    ],
  },
  {
    slug: "discord",
    name: "Discord",
    category: "Chat",
    colour: "#8a94ff",
    short: "DC",
    about: "Send live cricket updates to a Discord server channel.",
    intro:
      "For college teams and gaming groups that live on Discord. Wickets land in the channel while people are still arguing about the last one.",
    triggers: EVENTS,
    actions: [{ name: "Post to a channel", text: "One message for each event you choose, with the score and a link." }],
    steps: [
      {
        title: "Make a Discord webhook",
        text: "In your server, open the channel's settings, then Integrations, then Webhooks. Make a new one and copy its address.",
      },
      {
        title: "Paste it into Studio",
        text: `${STUDIO}, choose Discord, paste the address and pick a match and events.`,
      },
      { title: "Send a test", text: "Press Send a test and look in the channel." },
    ],
  },
  {
    slug: "whatsapp",
    name: "WhatsApp",
    category: "Chat",
    colour: "#5fdc8c",
    short: "WA",
    suggest: true,
    about: "Share a live match to any WhatsApp group in two taps.",
    intro:
      "The family group is where club cricket is followed. Share the match once, and the link always opens on the ball being bowled now.",
    triggers: [{ name: "You press Share", text: "On any match page, or at the scoring desk." }],
    actions: [{ name: "Share the match", text: "The current score and a link that stays live for the whole match." }],
    steps: [
      { title: "Open the match", text: "Any match page works, including one you're scoring." },
      { title: "Press Share", text: "Choose WhatsApp and then the group. On a computer, choose Copy link instead." },
      { title: "That's all", text: "People who open the link see the live score without an account." },
    ],
  },
  {
    slug: "zapier",
    name: "Zapier",
    category: "Automation",
    colour: "#ff9a5c",
    short: "ZP",
    suggest: true,
    about: "Start a Zap when a wicket falls or a match ends.",
    intro:
      "Connect match events to thousands of other apps. Add each result to a sheet, email the winning captain, or light up the clubhouse.",
    triggers: EVENTS,
    actions: [{ name: "Start a Zap", text: "Sends the event as JSON to a Webhooks by Zapier trigger." }],
    steps: [
      {
        title: "Make a Zap",
        text: "Choose Webhooks by Zapier as the trigger, then Catch Hook, and copy the address it gives you.",
      },
      { title: "Add it as a webhook", text: `${STUDIO}, choose Zapier, paste the address and pick your events.` },
      {
        title: "Send a test",
        text: "Press Send a test, then Test trigger in Zapier. The fields appear, ready to use in the next step.",
      },
    ],
    note: "Webhooks by Zapier may need a paid Zapier plan.",
  },
  {
    slug: "webhooks",
    name: "Webhooks",
    category: "Developer",
    colour: "#ff8fb5",
    short: "WH",
    suggest: true,
    about: "Signed JSON to your own server, with automatic retries.",
    intro:
      "Each event is saved in the same database transaction as the ball that caused it, then delivered. If your server is down, we try again for about 20 hours.",
    triggers: EVENTS,
    actions: [
      { name: "POST to your address", text: "JSON with an HMAC-SHA256 signature, so you can check it came from us." },
    ],
    steps: [
      {
        title: "Add your address",
        text: `${STUDIO}, choose Webhook and enter an https address. You're shown a signing secret once. Keep it safe.`,
      },
      {
        title: "Check the signature",
        text: "Compare the Krikbuzz-Signature header with your own HMAC of the raw body.",
        code: SIGNATURE_SAMPLE,
      },
      {
        title: "Answer with a 2xx",
        text: "Reply within five seconds. Anything else counts as a failure and is tried again. Each delivery and its answer is listed in Studio.",
      },
    ],
  },
  {
    slug: "github",
    name: "GitHub",
    category: "Developer",
    colour: "#b9bdd9",
    short: "GH",
    about: "Keep a copy of every match in a repository with a GitHub Action.",
    intro:
      "A scheduled workflow fetches a match as JSON and commits it. You get a full history of the season, in a place you control.",
    triggers: [
      { name: "On a schedule", text: "As often as you like." },
      { name: "By hand", text: "Run the workflow whenever you want a fresh copy." },
    ],
    actions: [{ name: "Commit the match", text: "Every ball as JSON, saved to your repository." }],
    steps: [
      { title: "Pick a repository", text: "Any repository works, and a private one is fine." },
      {
        title: "Add this workflow",
        text: "Save it as .github/workflows/cricket.yml and change the match id.",
        code: `name: Save the match
on:
  schedule: [{ cron: "0 * * * *" }]
  workflow_dispatch:
permissions: { contents: write }
jobs:
  save:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v7
      - run: curl -fsS "$SITE/api/matches/$MATCH/balls?since=0" -o "$MATCH.json"
        env: { SITE: "{site}", MATCH: "demo" }
      - run: |
          git config user.name "Match saver"
          git config user.email "actions@users.noreply.github.com"
          git add . && git diff --cached --quiet || git commit -m "Latest balls" && git push`,
      },
      {
        title: "Run it once",
        text: "Open the Actions tab, choose the workflow and press Run. The file appears in your repository.",
      },
    ],
  },
  {
    slug: "obs",
    name: "OBS and YouTube Live",
    category: "Broadcast",
    colour: "#c7a6ff",
    short: "TV",
    suggest: true,
    about: "A live score strip for your stream, with a see-through background.",
    intro:
      "Streaming the match from a phone or camera? Add one browser source and the score, the batters and this over appear on top of the picture, in the batting side's colours.",
    triggers: [{ name: "Every ball", text: "The strip updates within a second of the scorer's tap." }],
    actions: [{ name: "Show the score", text: "Score, overs, batters, bowler, this over, and what the chase needs." }],
    steps: [
      {
        title: "Copy the overlay address",
        text: "It is your match address with overlay in place of match.",
        code: "{site}/overlay/demo",
      },
      {
        title: "Add a browser source",
        text: "In OBS, add a Browser source, paste the address, and set the size to 1920 by 1080.",
      },
      { title: "Go live", text: "The background is transparent, so only the score strip covers your picture." },
    ],
  },
  {
    slug: "google-sheets",
    name: "Google Sheets",
    category: "Data",
    colour: "#6fd3a0",
    short: "GS",
    about: "Pull a live scorecard into a sheet with one formula.",
    intro: "For season tables, player averages or the club newsletter. The sheet refreshes itself.",
    triggers: [{ name: "Sheets refreshes", text: "Google fetches the scorecard again about once an hour." }],
    actions: [{ name: "Fill the sheet", text: "Batters and bowlers for both innings, one row each." }],
    steps: [
      { title: "Open a sheet", text: "Start with an empty tab." },
      {
        title: "Paste this into A1",
        text: "Change demo to your match id.",
        code: `=IMPORTDATA("{site}/api/matches/demo/scorecard.csv")`,
      },
      {
        title: "Use the numbers",
        text: "Point your own formulas and charts at the tab. They update when the scorecard does.",
      },
    ],
  },
  {
    slug: "calendar",
    name: "Google and Apple Calendar",
    category: "Data",
    colour: "#7cc0ff",
    short: "31",
    about: "Upcoming matches in your calendar, kept up to date.",
    intro: "Subscribe once. New fixtures appear on their own, and a changed start time moves the event.",
    triggers: [{ name: "A match is scheduled", text: "Or its time, title or venue changes." }],
    actions: [{ name: "Update the calendar", text: "One event for each match, with its venue and live link." }],
    steps: [
      {
        title: "Copy the calendar address",
        text: "It lists every public match with a start time.",
        code: "{site}/api/matches/calendar.ics",
      },
      {
        title: "Subscribe to it",
        text: "In Google Calendar choose Other calendars, then From URL. In Apple Calendar choose File, then New Calendar Subscription.",
      },
      { title: "Set a reminder", text: "Your calendar app can remind you before each match." },
    ],
  },
];

export const integration = (slug: string) => INTEGRATIONS.find((i) => i.slug === slug);
