import { Link } from "../../../ui/bits.tsx";
import type { LegalSection } from "../../layout/LegalLayout.tsx";
import { Table } from "../../parts/Table.tsx";
import { COMPANY } from "../company.ts";

export const privacy = {
  title: "Privacy Policy",
  updated: "27 December 2026",
  intro: (
    <p>
      We keep what the app needs to work and delete the rest on a timer. There are no ads and no trackers, and we don't
      sell anything about you.
    </p>
  ),
  sections: [
    {
      id: "who",
      title: "Who we are",
      body: (
        <>
          <p>
            {COMPANY.name} is run by its developer, <a href={COMPANY.github}>{COMPANY.builder}</a>, in India. In this
            policy "we" means that one person. Under India's Digital Personal Data Protection Act we are the data
            fiduciary for your account, and under the GDPR we are the controller.
          </p>
          <p>
            When a club or an agency uses Studio to run its matches, that organisation decides what goes in. For that
            data we work on its behalf, under the <Link href="/dpa">Data Processing Agreement</Link>.
          </p>
        </>
      ),
    },
    {
      id: "what",
      title: "What we collect, and for how long",
      body: (
        <>
          <p>
            You can watch any match without an account. Then the only thing we handle about you is your network address,
            and only for an hour.
          </p>
          <Table
            head={["What", "Why", "Kept for"]}
            labels={[1, 2]}
            rows={[
              [
                "Your email and name, and a scrambled password",
                "To log you in, and to show your name next to your messages and points",
                "Until you delete your account",
              ],
              [
                "If you log in with Google or GitHub: which one",
                "So the same button works next time. We don't get your password or your contacts",
                "Until you delete your account",
              ],
              ["The overs you called and your points", "For the leaderboard", "Until you delete your account"],
              [
                "Chat messages",
                "To show them to people watching the match",
                "7 days. The same for messages that were stopped",
              ],
              [
                "Questions you ask the match",
                "To see which answers were wrong. They aren't linked to your account",
                "14 days",
              ],
              [
                "An address your browser gives us for alerts",
                "To send wicket alerts for one match",
                "Until that match ends, or you turn them off",
              ],
              [
                "Matches, teams and players you add in Studio",
                "They are the scorebook",
                "Until you delete them, or your account. If a match is on the public page, it stays when you leave, without your name",
              ],
              [
                "Practice matches",
                "To learn the desk on",
                "They leave the lists after 2 days, and go when you delete them or your account",
              ],
              ["What was done in Studio, by whom and when", "So a score can be explained later", "90 days"],
              ["Questions to us and reports, with your email", "To answer you", "180 days"],
              ["Which emails you want", "To respect it", "Until you change it"],
              [
                "Your network address (IP)",
                "To slow down password guessing, spam and floods",
                "1 hour. Our host keeps its own short logs",
              ],
              ["Counts of how many people are watching", "To show the number", "1 hour. They're only counts"],
            ]}
          />
        </>
      ),
    },
    {
      id: "device",
      title: "What stays on your device",
      body: (
        <>
          <p>
            Your browser stores your login, the last scorecard you opened, and any balls you scored that haven't been
            sent yet. It also stores the app itself, so it opens with no signal. Clearing the site's data removes all of
            it.
          </p>
          <p>
            We set one cookie, and only if you log in with Google or GitHub. It ties the two halves of that login
            together and lasts ten minutes. That's why there's no cookie banner.
          </p>
        </>
      ),
    },
    {
      id: "ai",
      title: "What AI sees",
      body: (
        <>
          <p>
            Three things are sent to an AI provider: chat messages, to check them for abuse; questions to the match, to
            understand them; and the facts of each ball, to write about it. We send the text alone, without your name,
            email or anything else about you.
          </p>
          <p>
            The provider may keep that text for a while under its own terms, and some plans let it use the text to
            improve its service. So please don't put anything private in a chat message or a question. The{" "}
            <Link href="/subprocessors">list of subprocessors</Link> names the provider in use.
          </p>
          <p>
            If AI stops one of your messages, no other decision about you follows from it. A person can look at it if
            you ask.
          </p>
        </>
      ),
    },
    {
      id: "players",
      title: "If your name is in a scorecard",
      body: (
        <>
          <p>
            Scorecards show players' names, and players often don't have an account. Whoever sets up the match is
            responsible for asking them, and for asking a parent or guardian when a player is under 18. Initials work
            fine.
          </p>
          <p>
            Only people with the link can open a match, unless its creator asks for a place on the{" "}
            <Link href="/matches">Matches page</Link> and gets one. The public test logins can't see matches that are
            only for people with the link, or what you write to us.
          </p>
          <p>
            If your name, or your child's, is on a scorecard and you want it gone,{" "}
            <Link href="/support">write to us</Link> with the link to the match. You don't need an account and you don't
            need a reason.
          </p>
        </>
      ),
    },
    {
      id: "where",
      title: "Where it is, and who helps us",
      body: (
        <>
          <p>
            The database and the servers are in Mumbai. The pages themselves are copied to places nearer to you so they
            open faster; those copies hold no personal data. AI providers and the services that deliver alerts may work
            outside India.
          </p>
          <p>
            We use a few companies to run the service, and they may only use the data for that. All of them are on the{" "}
            <Link href="/subprocessors">subprocessors page</Link>. We'd hand data to an authority only if the law
            requires it, and we'd tell you unless the law forbids that too.
          </p>
        </>
      ),
    },
    {
      id: "rights",
      title: "Your rights",
      body: (
        <>
          <p>
            The DPDP Act gives rights to people in India and the GDPR to people in Europe. We give the same ones to
            everybody:
          </p>
          <Table
            head={["You can", "How"]}
            rows={[
              [
                "See what we have about you",
                <>
                  <Link href="/me">Your account</Link> shows most of it. Ask us for a full copy in a common file format
                </>,
              ],
              [
                "Correct it",
                <>
                  Change your name in <Link href="/me">your account</Link>, or ask us for the rest
                </>,
              ],
              [
                "Delete it",
                <>
                  <Link href="/me">Your account</Link> has a button for it. It removes your account, your messages, your
                  overs and anything you wrote to us, at once. It can't be undone
                </>,
              ],
              [
                "Object, limit how we use it, or take back your consent",
                "Turn off alerts and emails yourself, or ask us",
              ],
              ["Name someone to use these rights for you", "Ask us. This one comes from the DPDP Act"],
            ]}
          />
          <p>
            We answer within 30 days, and it costs nothing. If you're not happy with the answer, you can complain to the
            Data Protection Board of India, or to the authority in your own country.
          </p>
        </>
      ),
    },
    {
      id: "why",
      title: "Our legal reasons",
      body: (
        <ul>
          <li>Your account, your overs and your matches: we need them to give you what you signed up for.</li>
          <li>
            Limits, moderation and the activity log: we have a fair interest in keeping the service safe, and we keep it
            small.
          </li>
          <li>Alerts and emails: your consent, which you can take back at any time.</li>
        </ul>
      ),
    },
    {
      id: "children",
      title: "Under 18",
      body: (
        <p>
          If you're under 18, ask a parent or guardian before you make an account. If we learn that a child has one
          without that, we'll remove it. We don't track anyone or aim ads at anyone, whatever their age.
        </p>
      ),
    },
    {
      id: "changes",
      title: "Changes to this policy",
      body: (
        <p>
          When something here changes, the date at the top changes and the <Link href="/changelog">changelog</Link> says
          what is different. If a change matters to your rights, we'll put a notice on the site at least 14 days before
          it applies.
        </p>
      ),
    },
    {
      id: "contact",
      title: "Contact about privacy",
      body: (
        <p>
          {COMPANY.privacyEmail ? (
            <>
              Write to <a href={`mailto:${COMPANY.privacyEmail}`}>{COMPANY.privacyEmail}</a>, or use
            </>
          ) : (
            "Use"
          )}{" "}
          the <Link href="/support">support form</Link> and start your message with "Privacy". It goes to the person
          named at the top, who also answers for complaints about how we handle data.
        </p>
      ),
    },
  ] satisfies LegalSection[],
};
