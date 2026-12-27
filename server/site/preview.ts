import { chase } from "../../shared/cricket.ts";
import type { MatchInfo, Score, Team } from "../../shared/types.ts";

const ENTITIES: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" };
const safe = (text: string) => text.replace(/[&<>"]/g, (c) => ENTITIES[c]!);

function words(m: MatchInfo): [title: string, about: string] {
  const at = (t: Team, s: Score) => `${t.name} ${s.runs}/${s.wickets}`;
  if (m.status === "scheduled")
    return [
      `${m.home.name} v ${m.away.name}`,
      `${m.title}${m.venue ? ` at ${m.venue}` : ""}. Follow it ball by ball when it starts.`,
    ];
  const title = `${at(m.batting, m.score)} (${m.score.overs} overs)`;
  const left = chase(m.score, m.overs);
  if (m.result) return [title, `${m.result}. See the full scorecard.`];
  return [
    title,
    left
      ? `They need ${left.need} from ${left.ballsLeft} balls to beat ${m.bowling.name}.`
      : `Batting first against ${m.bowling.name}. Follow it ball by ball.`,
  ];
}

/**
 * What WhatsApp, Slack and the others read when somebody shares a match, so the score is in the message itself.
 * Only those readers get this page: vercel.json sends everyone else to the app.
 */
export function preview(m: MatchInfo, site: string, path: string) {
  const [title, about] = words(m).map(safe) as [string, string];
  const url = safe(site + path);
  return `<!doctype html>
<html lang="en-IN">
<head>
<meta charset="utf-8">
<title>${title}</title>
<meta name="description" content="${about}">
<meta property="og:site_name" content="Krikbuzz Live">
<meta property="og:type" content="website">
<meta property="og:title" content="${title}">
<meta property="og:description" content="${about}">
<meta property="og:url" content="${url}">
<meta property="og:image" content="${site}/og.png">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta name="twitter:card" content="summary_large_image">
</head>
<body>
<h1>${title}</h1>
<p>${about}</p>
<p><a href="${url}">Open the match</a></p>
</body>
</html>`;
}
