import type { ReactNode } from "react";
import { Link } from "../../ui/bits.tsx";

/** Questions people ask first, by who asks them. */
export const FAQ: { who: string; items: [string, ReactNode][] }[] = [
  {
    who: "Watching",
    items: [
      [
        "My phone lost its connection. Did I miss a ball?",
        <>
          No. When you're back, the app asks for every ball after the last one you saw and plays them in order before
          anything new. Until then you still have the last scorecard.
        </>,
      ],
      [
        "When does an over lock?",
        <>
          When its first ball is bowled. You get one call for each over: 10 points for the right number of runs, and 3
          if it was the one next to it.
        </>,
      ],
      [
        "Why was my message stopped?",
        <>
          Every message is checked for abuse before anyone sees it, and sometimes that check is wrong. Say it another
          way, or send us the message with the form and a person will look at it.
        </>,
      ],
      [
        "How do I get an alert when a wicket falls?",
        <>
          Press the bell on the match page. On an iPhone, add the site to your home screen first and open it from there,
          because Safari only allows alerts that way.
        </>,
      ],
      [
        "Who are these teams?",
        <>
          We made them up. The demo match is bowled by a simulator all day and night, so there's always something to
          watch. Matches that people score themselves have real teams.
        </>,
      ],
    ],
  },
  {
    who: "Scoring",
    items: [
      [
        "How do I score a match?",
        <>
          <Link href="/signup">Create an account</Link>, open <Link href="/studio">Studio</Link> and press Create a
          match. Paste your two team lists, pick the overs, and score from your phone. To learn the desk first, start a
          practice match: the teams are ready, and it clears itself away after two days.
        </>,
      ],
      [
        "Who can see my match?",
        <>
          Anyone you send the link to. They don't need an account. Nobody else can find it, unless you ask for a place
          on the <Link href="/matches">Matches page</Link> and one of our admins says yes.
        </>,
      ],
      [
        "I pressed the wrong button. Now what?",
        <>
          Press Undo. The score goes back for everyone within a second, and fans see that it was corrected. You can take
          back more than one ball.
        </>,
      ],
      [
        "What if there's no signal at the ground?",
        <>
          Keep scoring. The balls wait on your phone and go out in order when it finds a network. Don't clear the
          browser or switch phones before that.
        </>,
      ],
      [
        "Can I show the score on our stream?",
        <>
          Yes. Every match has a strip with a clear background for OBS and similar programs. Open your match in Studio,
          choose Share, and paste the address as a browser source.
        </>,
      ],
    ],
  },
  {
    who: "Your account",
    items: [
      [
        "I forgot my password",
        <>
          Ask for a link on <Link href="/reset-password">the reset page</Link>. A person sends it, so give it a little
          time.
        </>,
      ],
      [
        "I lost the phone with my login codes",
        <>
          Log in with one of the eight recovery codes you got when you turned on two-step login. If those are gone too,
          write to us from the email on your account.
        </>,
      ],
      [
        "How do I delete my account?",
        <>
          Go to <Link href="/me">your account</Link> and choose Delete account, at the end of the page. Your messages,
          calls, points, teams and matches go with it at once. Only a match on the public Matches page stays, without
          your name.
        </>,
      ],
      [
        "Is it free?",
        <>
          Yes. If that ever changes you'll hear it at least 30 days before, and nothing gets charged unless you choose
          it.
        </>,
      ],
    ],
  },
];
