import { INTEGRATIONS } from "../site/content/integrations.ts";
import { SOLUTIONS } from "../site/content/solutions.ts";

/**
 * The title and description of every page. The app shows them in the tab, and the build writes
 * them into a separate HTML file for each page, so search engines and link previews see them too.
 */
export interface PageInfo {
  path: string;
  title: string;
  about: string;
  /** Kept out of the sitemap. */
  hidden?: boolean;
}

const NAME = "Krikbuzz Live";
export const PAGES: PageInfo[] = [
  {
    path: "/",
    title: `${NAME}: every ball, on every phone, within a second`,
    about: "A live cricket match centre fans can play along with, and the scoring desk that runs it.",
  },
  {
    path: "/matches",
    title: `Matches | ${NAME}`,
    about: "Every live match, what's coming up, the latest results with their scorecards, and the league table.",
  },
  {
    path: "/features",
    title: `Features | ${NAME}`,
    about: "Follow every ball, call the next over, ask the match anything, and score your own match from a phone.",
  },
  ...SOLUTIONS.map((s) => ({ path: `/solutions/${s.slug}`, title: `${s.name} | ${NAME}`, about: s.about })),
  {
    path: "/integrations",
    title: `Integrations | ${NAME}`,
    about: "Send wickets, overs and results to Slack, Discord, Zapier, GitHub or your own server.",
  },
  ...INTEGRATIONS.map((i) => ({
    path: `/integrations/${i.slug}`,
    title: `${i.name} integration | ${NAME}`,
    about: i.about,
  })),
  {
    path: "/docs",
    title: `Documentation | ${NAME}`,
    about: "Quickstart, authentication, API keys, webhooks, and the live feed over WebSocket.",
  },
  { path: "/changelog", title: `Changelog | ${NAME}`, about: "What is new, improved and fixed." },
  {
    path: "/security",
    title: `Security | ${NAME}`,
    about: "How accounts, scores and personal data are protected, and how to report a problem.",
  },
  {
    path: "/status",
    title: `System status | ${NAME}`,
    about: "Checked every five minutes: the website, the API, the database, the live feed and webhooks.",
  },
  { path: "/about", title: `About | ${NAME}`, about: "Why this exists, how it is built, and who builds it." },
  {
    path: "/privacy",
    title: `Privacy Policy | ${NAME}`,
    about: "What we collect, how long we keep it, and your rights under the DPDP Act and GDPR.",
  },
  {
    path: "/terms",
    title: `Terms of Service | ${NAME}`,
    about: "The rules for accounts, matches and the content you add.",
  },
  {
    path: "/acceptable-use",
    title: `Acceptable Use Policy | ${NAME}`,
    about: "What isn't allowed: scraping, abuse, spam and malware.",
  },
  {
    path: "/dpa",
    title: `Data Processing Agreement | ${NAME}`,
    about: "How we handle personal data for the clubs and leagues that use Studio.",
  },
  {
    path: "/subprocessors",
    title: `Subprocessors | ${NAME}`,
    about: "The companies that process data for us, what they do and where.",
  },
  {
    path: "/signup",
    title: `Sign up | ${NAME}`,
    about: "Create a free account to predict overs, chat and score matches.",
  },
  { path: "/login", title: `Log in | ${NAME}`, about: "Log in to your Krikbuzz Live account." },
  {
    path: "/me",
    title: `Your account | ${NAME}`,
    about: "Your points, the overs you called, and your settings.",
    hidden: true,
  },
  { path: "/reset-password", title: `Reset your password | ${NAME}`, about: "Choose a new password.", hidden: true },
  {
    path: "/support",
    title: `Support | ${NAME}`,
    about: "Answers to common questions, and a form that reaches a person.",
  },
  {
    path: "/unsubscribe",
    title: `Email preferences | ${NAME}`,
    about: "Choose which emails you get, or stop them all.",
    hidden: true,
  },
];

export const pageInfo = (path: string) => PAGES.find((p) => p.path === path);
