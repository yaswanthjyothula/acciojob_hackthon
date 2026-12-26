import { Link } from "../../../ui/bits.tsx";
import type { LegalSection } from "../../layout/LegalLayout.tsx";

export const acceptableUse = {
  title: "Acceptable Use Policy",
  updated: "27 December 2026",
  intro: (
    <p>
      Matches here belong to the people playing and watching them. This page lists what spoils that, and what we do
      about it.
    </p>
  ),
  sections: [
    {
      id: "scraping",
      title: "Scraping",
      body: (
        <>
          <p>
            Don't take data off the pages with a bot. There's an open <Link href="/docs">API and live feed</Link> that
            gives you the same scores, faster and with less load on everyone.
          </p>
          <p>
            Whichever way you get it, don't collect people's names, messages or points to build a database of people, to
            sell, or to train an AI model.
          </p>
        </>
      ),
    },
    {
      id: "limits",
      title: "Getting around the limits",
      body: (
        <ul>
          <li>
            Don't use extra accounts, keys or networks to go past a <Link href="/docs#limits">limit</Link>.
          </li>
          <li>
            Don't flood the service or try to slow it down. If you want to run a load test,{" "}
            <Link href="/support">ask us first</Link> and we'll agree a time.
          </li>
          <li>If you get status 429, wait for as long as it says.</li>
        </ul>
      ),
    },
    {
      id: "spam",
      title: "Spam and abuse",
      body: (
        <ul>
          <li>
            No abuse, threats, hate or harassment, in any language. Teasing a team is fine. Going after a person isn't.
          </li>
          <li>No sexual content, and none at all that involves children. We report that to the authorities.</li>
          <li>No adverts, chain messages, or links to win something.</li>
          <li>Don't post anyone's phone number, address or private photos.</li>
          <li>Don't use team, player or match names to say what the chat wouldn't let you.</li>
        </ul>
      ),
    },
    {
      id: "malware",
      title: "Malware and break-ins",
      body: (
        <>
          <p>
            Don't upload, link to or send malware or fake login pages. Don't point a webhook at a system that isn't
            yours. Don't try to get into someone else's account or matches.
          </p>
          <p>
            Looking for weaknesses to help us fix them is welcome, within the{" "}
            <Link href="/security#report">rules on the security page</Link>.
          </p>
        </>
      ),
    },
    {
      id: "fakes",
      title: "Fakes and betting",
      body: (
        <ul>
          <li>Don't pass off a made-up match as a real one, or pretend to be a league, a club or a broadcaster.</li>
          <li>Don't change a score to mislead people. Every correction is recorded.</li>
          <li>Don't use the scores, the feed or the predictions for betting.</li>
        </ul>
      ),
    },
    {
      id: "what-happens",
      title: "What happens if you do",
      body: (
        <>
          <p>It depends on how bad it is, and on whether it's the first time:</p>
          <ol>
            <li>The message is stopped or hidden.</li>
            <li>You can't chat for a while. You'll see until when.</li>
            <li>A key is switched off, or the account is paused.</li>
            <li>The account is closed.</li>
          </ol>
          <p>
            We can go straight to the last step for something serious. If you think we got it wrong,{" "}
            <Link href="/support">tell us</Link>. A person will look at it.
          </p>
        </>
      ),
    },
    {
      id: "report",
      title: "Seen something?",
      body: (
        <p>
          <Link href="/support">Send us the link to the match and roughly when it was</Link>. The people who run a match
          can also hide messages in it straight away.
        </p>
      ),
    },
  ] satisfies LegalSection[],
};
