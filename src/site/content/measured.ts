/**
 * Every number the site claims, in one place, with how it was measured.
 * Nothing goes here that a test or the live database didn't produce.
 */
export interface Measured {
  value: string;
  label: string;
  how: string;
}

export const MEASURED: Record<string, Measured> = {
  beat: {
    value: "2.5 s",
    label: "between balls on the always-live demo",
    how: "The database bowls it, so it carries on with no web server awake.",
  },
  missed: {
    value: "0",
    label: "balls missed or repeated after a dropped connection",
    how: "50 clients, 10 of them cut off and reconnected during the run. npm run load.",
  },
  fans: {
    value: "50 of 50",
    label: "fans got every ball within a second",
    how: "The same load test the contest describes. npm run load.",
  },
  reach: {
    value: "Under 1 s",
    label: "from the scorer's tap to every fan's screen",
    how: "Shown live on the scoring desk, measured for each ball.",
  },
  tap: { value: "1 tap", label: "to score most balls", how: "Runs off the bat need one tap. Extras need two." },
  kept: {
    value: "For good",
    label: "your scorecards are kept",
    how: "Only the simulator's endless demo is trimmed, after 36 hours.",
  },
};
