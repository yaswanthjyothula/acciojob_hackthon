import type { SiteFacts } from "../../../../shared/site.ts";
import { useLoad } from "../../../lib/hooks.ts";
import { Link } from "../../../ui/bits.tsx";
import type { LegalSection } from "../../layout/LegalLayout.tsx";
import { Table } from "../../parts/Table.tsx";

const at = (href: string, name: string) => (
  <a href={href} target="_blank" rel="noreferrer">
    {name}
  </a>
);

const AI: Record<string, { name: string; href: string }> = {
  gemini: { name: "Google (Gemini API)", href: "https://ai.google.dev/gemini-api/terms" },
  groq: { name: "Groq", href: "https://groq.com/privacy-policy" },
  gateway: { name: "Vercel AI Gateway", href: "https://vercel.com/docs/ai-gateway" },
};

/** The AI providers come from the server, so the table can't name one that isn't in use. */
function Providers() {
  const { data } = useLoad<SiteFacts>("/site/facts");
  const ai = (data?.ai ?? []).flatMap((id) => AI[id] ?? []);
  return (
    <Table
      head={["Company", "What it does for us", "What it handles", "Where"]}
      labels={[1, 2, 3]}
      rows={[
        [
          at("https://vercel.com/legal/dpa", "Vercel"),
          "Runs our servers and delivers the pages",
          "Everything you send us, while we process it, and your network address",
          "Servers in Mumbai. Pages from the nearest of its locations",
        ],
        [
          at("https://supabase.com/legal/privacy-resources/data-residency-and-transfers-faq", "Supabase"),
          "Hosts the database",
          "Everything we store",
          "Mumbai, on Amazon Web Services",
        ],
        ...(ai.length
          ? ai.map((p) => [
              at(p.href, p.name),
              "Checks chat, understands questions, writes commentary and summaries",
              "The text of messages and questions, and the facts of each ball. No names or emails of users",
              "United States and other countries",
            ])
          : [
              [
                "An AI provider",
                "Checks chat, understands questions, writes commentary and summaries",
                data ? "None is connected right now. Rules and templates do this work" : "Loading",
                "Not in use",
              ],
            ]),
        [
          "Google, Mozilla, Apple or Microsoft",
          "Delivers wicket alerts, only if you turn them on. Your browser decides which one",
          "The alert, encrypted so that only your browser can read it",
          "Depends on your browser",
        ],
      ]}
    />
  );
}

export const subprocessors = {
  title: "Subprocessors",
  updated: "27 December 2026",
  intro: <p>The companies that handle data so we can run this service. There are few, and each is here for one job.</p>,
  sections: [
    { id: "list", title: "In use now", body: <Providers /> },
    {
      id: "not-listed",
      title: "Companies that aren't subprocessors",
      body: (
        <>
          <p>
            <strong>Google and GitHub, when you log in with them.</strong> You already have an account there. They
            confirm your email to us and learn that you logged in here.
          </p>
          <p>
            <strong>Slack, Discord, Zapier or your own server.</strong> When someone{" "}
            <Link href="/integrations">connects one</Link>, we send it wickets, overs and results of their matches
            because they asked us to.
          </p>
        </>
      ),
    },
    {
      id: "changes",
      title: "When this list changes",
      body: (
        <p>
          A new company appears here at least 14 days before it handles any data, and the{" "}
          <Link href="/changelog">changelog</Link> says so. If you run matches for an organisation and object to one,
          the <Link href="/dpa#subprocessors">Data Processing Agreement</Link> says what happens next.
        </p>
      ),
    },
  ] satisfies LegalSection[],
};
