import { Link } from "../../../ui/bits.tsx";
import type { LegalSection } from "../../layout/LegalLayout.tsx";
import { COMPANY } from "../company.ts";

export const terms = {
  title: "Terms of Service",
  updated: "27 December 2026",
  intro: <p>The rules for using {COMPANY.name}. By making an account or using the service, you agree to them.</p>,
  sections: [
    {
      id: "account",
      title: "Your account",
      body: (
        <ul>
          <li>
            Use an email you can read, and a password you don't use elsewhere. You're responsible for what happens under
            your account.
          </li>
          <li>You need to be 18, or have a parent or guardian who agrees to these terms for you.</li>
          <li>
            One account for each person. Give a colleague their own instead of sharing yours, so the activity log means
            something.
          </li>
          <li>
            The test logins on this site are public. Anyone can use them and see what they do, so keep real matches out
            of them.
          </li>
          <li>
            If you think somebody got in, change your password. That logs out every other device. Then{" "}
            <Link href="/support">tell us</Link>.
          </li>
        </ul>
      ),
    },
    {
      id: "yours",
      title: "What you add stays yours",
      body: (
        <>
          <p>
            Your matches, teams, commentary and messages belong to you. You allow us to store them, show them to the
            people you share them with, and work out scores, charts and summaries from them. That permission ends when
            you delete them.
          </p>
          <p>
            You can export any match you score, whenever you like. Only add what you have the right to add. That
            includes people's names, as the <Link href="/privacy#players">Privacy Policy</Link> explains.
          </p>
        </>
      ),
    },
    {
      id: "predictions",
      title: "Predictions are for fun",
      body: (
        <p>
          Points have no value. There's nothing to pay, nothing to win, and no way to turn points into money. You may
          not use the service to run or support betting.
        </p>
      ),
    },
    {
      id: "scores",
      title: "Scores and AI",
      body: (
        <>
          <p>
            A score is as right as the person who entered it. If you need an official result, ask the people who run the
            match. The teams and players in the demo match are invented.
          </p>
          <p>
            Commentary, summaries and some answers are written by AI. We check their numbers and names against the
            scorebook, but the wording can still be clumsy or miss the point. Don't rely on it for a decision that
            matters.
          </p>
        </>
      ),
    },
    {
      id: "use",
      title: "Fair use",
      body: (
        <p>
          Follow the <Link href="/acceptable-use">Acceptable Use Policy</Link>. If you use the API or the live feed,
          stay within the <Link href="/docs#limits">limits</Link> and look after your keys. What a key does counts as
          something you did.
        </p>
      ),
    },
    {
      id: "price",
      title: "Price",
      body: (
        <p>
          {COMPANY.name} is free today. If a paid plan arrives, you'll get at least 30 days' notice, nothing will be
          charged unless you choose it, and you'll still be able to export what you have.
        </p>
      ),
    },
    {
      id: "availability",
      title: "Keeping it running",
      body: (
        <p>
          We aim to be up 99.9% of the time, and the <Link href="/status">status page</Link> shows how we're really
          doing. It's an aim and not a promise. We may change or remove a feature. If you depend on one, the{" "}
          <Link href="/changelog">changelog</Link> is where to look.
        </p>
      ),
    },
    {
      id: "ending",
      title: "Ending it",
      body: (
        <p>
          You can delete your account at any time, from <Link href="/me">your account page</Link>. We can pause or close
          an account that breaks these terms. Unless it's urgent, we'll tell you first and give you the chance to put it
          right and to export your matches.
        </p>
      ),
    },
    {
      id: "liability",
      title: "What we're responsible for",
      body: (
        <>
          <p>
            The service comes as it is. As far as the law allows, we don't promise that it will be free of faults,
            always available, or right for a particular purpose.
          </p>
          <p>
            As far as the law allows, we aren't liable for indirect losses, such as lost profit, lost sponsorship or a
            disputed result. For anything else, our total liability is limited to what you paid us in the twelve months
            before.
          </p>
          <p>
            Nothing here limits a responsibility that the law doesn't let anyone limit, or takes away rights you have as
            a consumer.
          </p>
        </>
      ),
    },
    {
      id: "law",
      title: "Law",
      body: (
        <p>
          The laws of India apply to these terms. Before going to a court, please{" "}
          <Link href="/support">write to us</Link> and give us 30 days to sort it out. If you live somewhere whose
          consumer law protects you more, you keep that protection.
        </p>
      ),
    },
    {
      id: "changes",
      title: "Changes",
      body: (
        <p>
          We may update these terms. The date at the top changes when we do, and the changelog says what's different. If
          you carry on using the service after a change takes effect, you accept it. If you don't agree, you can delete
          your account.
        </p>
      ),
    },
  ] satisfies LegalSection[],
};
