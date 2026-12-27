/** What the product does, grouped by what somebody is trying to get done. Each id has a working preview in Features.tsx. */
export interface Feature {
  id:
    | "tape"
    | "ground"
    | "chart"
    | "notice"
    | "call"
    | "ask"
    | "chat"
    | "pad"
    | "signal"
    | "fix"
    | "paste"
    | "stream"
    | "roles"
    | "socket"
    | "hooks";
  title: string;
  text: string;
  bullets: string[];
  link?: { href: string; label: string };
}

export interface Job {
  id: string;
  name: string;
  title: string;
  features: Feature[];
}

export const JOBS: Job[] = [
  {
    id: "follow",
    name: "Follow a match",
    title: "When you can't be at the ground",
    features: [
      {
        id: "tape",
        title: "Every ball, whatever your signal does",
        text: "Each ball has a number. If you drop off, your phone remembers the last one it saw and asks for the rest when it's back.",
        bullets: [
          "On every screen in under a second",
          "Missed balls arrive in order, before the next live one",
          "Tested with 50 fans, 10 of them cut off mid-match: none missed, none repeated",
        ],
        link: { href: "/docs#live-feed", label: "How the feed works" },
      },
      {
        id: "ground",
        title: "See where it went",
        text: "The 3D ground replays each ball from what the scorer recorded: how fast it was, how far it went and in which direction.",
        bullets: [
          "Three views: the pitch, the stands, and every shot of the innings",
          "Drawn on your own device, so there's no video to download",
          "If nobody marked where a shot went, the ground doesn't make it up",
        ],
        link: { href: "/match/demo", label: "Open the live match" },
      },
      {
        id: "chart",
        title: "A scorecard you can question",
        text: "Tap a batter to see every ball they faced. Compare the two innings over by over, and see where it turned.",
        bullets: [
          "Batters, bowlers, partnerships and the fall of each wicket",
          "Both innings on one chart, updated as each ball lands",
          "Every chart also opens as a table",
        ],
      },
      {
        id: "notice",
        title: "Know about the wicket with your phone in your pocket",
        text: "Turn on wicket alerts for the match you care about. The last scorecard you opened works with no signal at all.",
        bullets: [
          "Alerts come from the website, so there's no app to install",
          "They stop by themselves when the match ends",
          "Add it to your home screen and it opens offline",
        ],
      },
    ],
  },
  {
    id: "play",
    name: "Play along",
    title: "When watching isn't enough",
    features: [
      {
        id: "call",
        title: "Call the next over",
        text: "How many runs will it go for? Pick a range before the first ball. The right one is worth 10 points, the one next to it 3.",
        bullets: [
          "The database locks the over the moment its first ball is bowled",
          "One call for each fan in each over",
          "Points and the leaderboard settle as the over ends",
        ],
      },
      {
        id: "ask",
        title: "Ask the match anything",
        text: "Type a question or say it out loud, and have the answer read back to you while you're driving home.",
        bullets: [
          "Answers are looked up in the stored balls, then put into words by AI",
          "Every number and name is checked against the book before you see it",
          "If the book doesn't have the answer, you're told so",
        ],
      },
      {
        id: "chat",
        title: "Chat that stays about the cricket",
        text: "Messages reach everyone at once. Abuse doesn't get that far.",
        bullets: [
          "Rules catch the obvious at once, and an AI model reads the rest",
          "It understands Hindi, Telugu, Tamil and Bengali typed in English letters",
          "Five messages in ten seconds, then a short pause",
        ],
      },
    ],
  },
  {
    id: "score",
    name: "Score a match",
    title: "When somebody has to do the scoring",
    features: [
      {
        id: "pad",
        title: "One tap a ball",
        text: "Runs off the bat take one tap. A wicket asks only what it needs to know. This is the real pad, so try an over.",
        bullets: [
          "It knows the laws: free hits, who's on strike, and which bowlers may bowl next",
          "Works from the keyboard too: 0 to 6, W, and U to undo",
          "After each ball it tells you how fast it reached the fans",
        ],
        link: { href: "/signup", label: "Score your own match" },
      },
      {
        id: "signal",
        title: "It keeps scoring when the signal goes",
        text: "Most grounds have a dead corner. Carry on tapping. The balls wait on your phone and go out in order when the signal is back.",
        bullets: [
          "The full rules run on the phone, so the score stays right",
          "Each ball carries its own id, so sending it twice can't count it twice",
          "The desk always shows how many balls are still waiting",
        ],
      },
      {
        id: "fix",
        title: "Fix a mistake in front of everyone",
        text: "Take a ball back and every screen corrects itself. Nothing is rubbed out: the log keeps what was there, who changed it and when.",
        bullets: [
          "A correction has its own number, so nobody can miss it",
          "Predictions for that over are settled again",
          "Change who was on strike or where the shot went without undoing the ball",
        ],
      },
    ],
  },
  {
    id: "run",
    name: "Run the day",
    title: "When you're the one with the clipboard",
    features: [
      {
        id: "paste",
        title: "Two teams before the toss",
        text: "Paste the list from your group chat, however it was typed. Change it here and watch it being read.",
        bullets: [
          "Numbers, brackets, dashes and roles are all understood",
          "Pick a colour, and the match wears it whenever that team bats",
          "Squads are kept, so next week takes one tap",
        ],
      },
      {
        id: "stream",
        title: "Put the score on your stream",
        text: "Streaming from a phone or a camera? Add one web address to OBS and the live score lies over the picture.",
        bullets: [
          "A see-through page, 1920 by 1080",
          "Fours, sixes and wickets take over the whole strip",
          "If the connection drops, viewers keep seeing the last score",
        ],
        link: { href: "/integrations/obs", label: "Set it up in three steps" },
      },
      {
        id: "roles",
        title: "Everyone gets the keys they need",
        text: "Give the scorer one match and nothing else. Every change is written down with a name and a time.",
        bullets: [
          "Permissions are checked on the server for every request",
          "A log of every ball, correction and setting",
          "Two-step login for anyone who holds a role",
        ],
        link: { href: "/security", label: "How accounts are protected" },
      },
    ],
  },
  {
    id: "build",
    name: "Build with it",
    title: "When you want the data, not the page",
    features: [
      {
        id: "socket",
        title: "A feed you can open in a terminal",
        text: "Connect with the last number you saw. You get the balls you missed and then the live ones, on one socket. The demo needs no key.",
        bullets: [
          "Plain JSON over a WebSocket",
          "Corrections are messages too, with their own number",
          "The same balls are available over HTTP",
        ],
        link: { href: "/docs#quickstart", label: "Start with two commands" },
      },
      {
        id: "hooks",
        title: "Webhooks that arrive",
        text: "Send wickets, overs and results to Slack, Discord, Zapier or your own server.",
        bullets: [
          "Saved together with the ball that caused them, so a crash can't lose one",
          "Signed with HMAC-SHA256",
          "Tried again for about 20 hours if your server is down",
        ],
        link: { href: "/integrations", label: "See what connects" },
      },
    ],
  },
];

/** Who may do what. The server enforces the same list in server/studio/access.ts. */
export const ROLES: { what: string; who: [fan: boolean, scorer: boolean, admin: boolean, owner: boolean] }[] = [
  { what: "Watch, chat, ask and call overs", who: [true, true, true, true] },
  { what: "Create teams and matches, and score them", who: [true, true, true, true] },
  { what: "Score somebody else's match", who: [false, true, false, true] },
  { what: "Choose what the Matches page lists", who: [false, false, true, true] },
  { what: "Moderate chat, see the audience", who: [false, false, true, true] },
  { what: "Give people roles", who: [false, false, false, true] },
];
