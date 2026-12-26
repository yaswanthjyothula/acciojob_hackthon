import { Link } from "../../../ui/bits.tsx";
import type { LegalSection } from "../../layout/LegalLayout.tsx";
import { Table } from "../../parts/Table.tsx";
import { COMPANY } from "../company.ts";

export const dpa = {
  title: "Data Processing Agreement",
  updated: "27 December 2026",
  intro: (
    <p>
      For clubs, leagues, schools and agencies that put people's data into Studio. It says what we may do with it, and
      what we do if something goes wrong.
    </p>
  ),
  sections: [
    {
      id: "roles",
      title: "Who does what",
      body: (
        <>
          <p>
            You decide which people's data goes into your matches and why. That makes you the data fiduciary under
            India's DPDP Act, and the controller under the GDPR. We store and process it for you, as your data
            processor.
          </p>
          <p>
            This agreement is part of the <Link href="/terms">Terms of Service</Link> and applies by itself when you use
            Studio for an organisation. If the two disagree about personal data, this one wins.
          </p>
        </>
      ),
    },
    {
      id: "what",
      title: "What we process",
      body: (
        <Table
          rows={[
            ["Whose data", "Players, scorers and others you name in a match, and fans who join in"],
            [
              "What data",
              "Names, playing roles, performances and dismissals; scorers' names and emails; chat messages and predictions in your matches",
            ],
            ["What for", "To score, show and summarise your matches, and to send the events you connect"],
            ["For how long", "While you use Studio, then as described under Return and deletion"],
            [
              "What to leave out",
              "Health data, identity numbers, contact details of players, and anything else a scorecard doesn't need",
            ],
          ]}
        />
      ),
    },
    {
      id: "promises",
      title: "What we promise",
      body: (
        <ul>
          <li>
            We use the data only to run the service for you and on your instructions. Using Studio counts as an
            instruction.
          </li>
          <li>We don't sell it, use it for ads, or train AI models on it.</li>
          <li>Anyone who can reach it is bound to keep it confidential. Today that is one person.</li>
          <li>
            We protect it as the <Link href="/security">security page</Link> describes, and we won't make that
            protection weaker.
          </li>
          <li>If someone asks us about data in your match, we pass it to you and help you answer.</li>
          <li>
            We help you with what the law asks of you, such as an impact assessment, as far as it concerns our service.
          </li>
        </ul>
      ),
    },
    {
      id: "yours",
      title: "What you promise",
      body: (
        <p>
          You have the right to add the data, you've told the people it's about, and you have a parent's or guardian's
          consent for anyone under 18. You give Studio access only to people who need it, and take it away when they
          don't.
        </p>
      ),
    },
    {
      id: "subprocessors",
      title: "Subprocessors",
      body: (
        <p>
          You agree to the companies on the <Link href="/subprocessors">subprocessors page</Link>. We bind them to the
          same duties and stay responsible for them. A new one appears on that page at least 14 days before it starts.
          If you object and we can't find another way, you can stop using the service and take your data with you.
        </p>
      ),
    },
    {
      id: "breach",
      title: "If there is a breach",
      body: (
        <>
          <p>
            These times count from the moment we know that personal data was lost, changed or seen by someone who
            shouldn't have.
          </p>
          <Table
            head={["When", "What we do"]}
            rows={[
              ["At once", "Stop it, and keep the evidence"],
              ["Within 24 hours", "Tell you what we know so far, by the email on your Studio account"],
              [
                "Within 72 hours",
                "Send a full report: what happened, whose data and how many people, what could follow from it, and what we've done and will do",
              ],
              ["As we learn more", "Update that report until it's closed"],
              ["Within 30 days", "Write down the cause and what we changed so it can't happen again"],
            ]}
          />
          <p>
            That leaves you time for your own duties. Both the DPDP Rules and the GDPR work with a limit of 72 hours for
            the report to the authority. Where the law makes us tell the Data Protection Board of India, an authority or
            the people themselves, we'll do that too, and coordinate it with you.
          </p>
        </>
      ),
    },
    {
      id: "transfers",
      title: "Other countries",
      body: (
        <p>
          Your matches are stored in Mumbai. Some subprocessors can reach data from other countries. For data from
          Europe, the European Commission's standard contractual clauses for controllers and processors apply between us
          and are part of this agreement.
        </p>
      ),
    },
    {
      id: "deletion",
      title: "Return and deletion",
      body: (
        <p>
          You can export every match yourself, at any time. When you stop using Studio, tell us to delete what you added
          and it's gone from our database within 30 days. Copies our providers keep for recovery run out on their own
          schedule.
        </p>
      ),
    },
    {
      id: "checks",
      title: "Checking on us",
      body: (
        <p>
          Ask us in writing and we'll answer questions about how we protect your data, once a year or after a breach.
          The <a href={COMPANY.repo}>code is public</a>, so your own people can check much of it whenever they like.
        </p>
      ),
    },
    {
      id: "signed",
      title: "A signed copy",
      body: (
        <p>
          If your organisation needs one, <Link href="/support">ask for it</Link> and give us its full name and address.
        </p>
      ),
    },
  ] satisfies LegalSection[],
};
