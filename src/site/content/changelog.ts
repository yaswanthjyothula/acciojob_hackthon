export type ChangeKind = "New" | "Improved" | "Fixed";
export interface Release {
  version: string;
  at: string;
  title: string;
  about: string;
  changes: [ChangeKind, string][];
}

/** Newest first. Times are when the work was finished in the public repository, in India. */
export const RELEASES: Release[] = [
  {
    version: "2.4.0",
    at: "2026-12-27T13:59:00+05:30",
    title: "Run your own match",
    about: "Studio is open to everyone. Bring two teams, and your match has a page of its own a minute later.",
    changes: [
      [
        "New",
        "Anyone with an account can create teams and real matches, not only practice ones. Your link works for whoever has it, and you can ask for a place on the public list.",
      ],
      ["New", "A Matches page: what's on now, what's coming up, the league table and the latest results."],
      [
        "New",
        "Every finished match keeps its page, with both scorecards and the charts. Before, it was gone as soon as the next match began.",
      ],
      [
        "New",
        "Correct a match's title, ground, start time and overs after you've made it. Delete a team you don't need, or an archived match with everything in it.",
      ],
      ["Improved", "A browser that can't draw in 3D gets a picture of the ground instead of an empty space."],
      [
        "Fixed",
        "When many people arrived at the same moment, some of them could miss chat messages. Now every server catches up on whatever it didn't hear.",
      ],
      [
        "Fixed",
        "An innings that ended while nobody was watching had no summary. Now every finished innings has one, and the AI rewrites it when the next fan arrives.",
      ],
      [
        "Fixed",
        "The shared test admin could read what people wrote to support. Now it sees only what anybody could find.",
      ],
      [
        "Fixed",
        "Deleting your account left your teams behind, where everybody could see them. Now they go with it, and so do your private matches.",
      ],
      ["Fixed", "The site needed iOS 16.4. It opens on iOS 15.4 and newer again."],
      ["Fixed", "The status page counted the hours before its first check as time offline."],
      ["Fixed", "Odd characters in a request gave a server error. Now you're told what's wrong with it."],
    ],
  },
  {
    version: "2.3.0",
    at: "2026-12-27T10:30:00+05:30",
    title: "Commentary you can hear",
    about: "The words caught up with the pictures, and both sides of the product are one tap away.",
    changes: [
      [
        "New",
        "The commentary runs over the 3D ground like captions on TV, and reads itself out if you'd rather listen.",
      ],
      ["New", "A tag shows which lines the AI wrote. Until its line is ready, you see a built-in one."],
      ["New", "Two demo logins beside the login form, one for the fan side and one for Studio."],
      ["Improved", "On a phone, the score, the commentary and the ground fit on the first screen."],
      [
        "Improved",
        "When an AI model is slow, a second one is asked, and a ball whose line failed the check is written again.",
      ],
      ["Fixed", 'Good lines were thrown away when they spelled a number out, like "seventy five".'],
    ],
  },
  {
    version: "2.2.0",
    at: "2026-12-27T03:03:00+05:30",
    title: "Documentation you can run",
    about: "Everything around the match got a proper home, and the answers got sharper.",
    changes: [
      ["New", "Documentation with a Run button on every call that's safe to try, against the match that is on now."],
      ["New", "A status page fed by a check every five minutes, and a list of integrations with a guide for each."],
      ["New", "Ask for help from the support page, and choose which emails you get."],
      [
        "Improved",
        "Ask the match knows eleven more things: dot balls, economy, strike rates, fifties, catches, head to heads and more.",
      ],
      [
        "Fixed",
        "When an AI model is busy, the next one answers. Before, the match fell back to simpler answers for minutes at a time.",
      ],
    ],
  },
  {
    version: "2.1.0",
    at: "2026-12-27T01:54:00+05:30",
    title: "The site wears the batting side's colours",
    about: "Watching got the same care as scoring.",
    changes: [
      [
        "New",
        "The page, the scoreboard and the 3D ground take on the colour of whoever is batting, and change over at the innings break.",
      ],
      ["New", "A see-through score strip for live streams, with boundaries and wickets across the full width."],
      ["New", "Two-step login with recovery codes, and logging in with Google or GitHub."],
      [
        "Improved",
        "Every shot on the 3D ground goes where the scorer marked it. If nobody marked it, the page says so.",
      ],
      ["Improved", "Predicting an over takes one tap, and you can watch the runs climb towards your call."],
    ],
  },
  {
    version: "2.0.0",
    at: "2026-12-27T01:29:00+05:30",
    title: "Score your own match",
    about: "Studio, the other half of the product. Anyone can start a practice match and score it from a phone.",
    changes: [
      [
        "New",
        "A scoring desk that takes one tap for most balls and knows the laws, down to who may bowl the next over.",
      ],
      ["New", "Scoring with no signal. Taps wait on the phone and go out in order when it comes back."],
      ["New", "Undo any ball. The correction reaches every fan as its own message, so nobody's score is left wrong."],
      ["New", "Teams from a pasted list, scorers for each match, chat moderation, an activity log and exports."],
      ["New", "API keys, and wickets, overs and results sent to Slack, Discord, Zapier or your own server."],
      ["Improved", "The simulator and people now score by the same rules, in the same place in the database."],
    ],
  },
  {
    version: "1.2.0",
    at: "2026-12-27T00:02:00+05:30",
    title: "Room for a crowd",
    about: "Made ready for more than one server, and measured with 50 fans at once.",
    changes: [
      ["New", "Balls reach every server through Redis when it's there, and through Postgres when it isn't."],
      ["New", "A load test with 50 fans, 10 of whom drop out and come back in the middle of it."],
      ["Fixed", "A connection that died quietly is dropped at once, so a phone catches up in seconds after a tunnel."],
      ["Fixed", "The offline scorecard opened to an empty page in some browsers."],
    ],
  },
  {
    version: "1.1.0",
    at: "2026-12-26T23:56:00+05:30",
    title: "The match in your pocket",
    about: "For the bus, the back of the class and everywhere else with bad signal.",
    changes: [
      ["New", "Install it like an app. The last scorecard opens with no network at all."],
      ["New", "Wicket alerts, even with the page closed."],
      ["New", "Ask the match out loud and hear the answer."],
      ["Fixed", "Commentary on an lbw now says clearly who won the decision."],
    ],
  },
  {
    version: "1.0.0",
    at: "2026-12-26T23:42:00+05:30",
    title: "First ball",
    about: "A match that never stops, and everything a fan needs to follow it.",
    changes: [
      [
        "New",
        "Every ball on every phone within a second. Lose your network and the balls you missed come back in order.",
      ],
      ["New", "Call the runs in the next over and climb a live leaderboard."],
      ["New", "Match chat, where abuse is stopped before anyone sees it."],
      [
        "New",
        "Commentary for each ball, a summary for each innings, and answers to your questions, all checked against the scorebook.",
      ],
    ],
  },
  {
    version: "0.1.0",
    at: "2026-12-26T23:35:00+05:30",
    title: "The scorebook",
    about: "Before there was anything to look at, there was a book that adds up.",
    changes: [
      ["New", "A T20 engine inside the database, with free hits, run outs, extras and a chase."],
      ["New", "A second, separate count of every ball, used in tests to prove the first one right."],
    ],
  },
];
