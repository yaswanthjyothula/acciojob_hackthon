/** Code shown on the site, written once. {site} becomes the address of the site it is read on. */
export const withSite = (text: string) =>
  text.replaceAll("{site}", location.origin).replaceAll("{ws}", location.origin.replace("http", "ws"));

/** Follows a match and never loses its place. Runs as it is on Node 22 or newer. */
export const FEED_SAMPLE = `// node feed.mjs
let seq = 0, wait = 500;

function connect() {
  const ws = new WebSocket("{ws}/ws?matchId=demo&since=" + seq);

  ws.onopen = () => { wait = 500; };
  ws.onmessage = ({ data }) => {
    const m = JSON.parse(data);
    if (m.type !== "ball" && m.type !== "undo") return;
    seq = m.seq; // this one number is all you have to remember
    if (m.type === "undo") console.log("Ball " + m.undoes + " was taken back");
    else console.log(m.overText, m.score.runs + "/" + m.score.wickets, m.commentary);
  };
  // Dropped? Come back with the last number. The balls you missed arrive first.
  ws.onclose = () => { setTimeout(connect, wait); wait = Math.min(wait * 2, 10_000); };
}
connect();`;

/** Scores a few balls of a practice match from a program. */
export const SCORE_SAMPLE = `// KEY=kb_... node score.mjs
async function post(path, body) {
  const res = await fetch("{site}/api/studio" + path, {
    method: "POST",
    headers: { authorization: "Bearer " + process.env.KEY, "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error);
  return data;
}

// Nobody else sees a practice match, and it clears itself away after two days.
const { id } = await post("/practice", { home: "hyd", away: "mum", overs: 2 });
console.log("Watch it: {site}/match/" + id);

let after = 0;
for (const ball of [{ bat: 4 }, { bat: 1 }, { extra: "wide", extras: 1 }, { bat: 6 }]) {
  // The id makes a retry safe. The same id is never counted twice.
  const action = { id: crypto.randomUUID(), after, kind: "ball", ball };
  const { desk } = await post("/matches/" + id + "/score", { actions: [action] });
  after = desk.seq;
  console.log(desk.score.runs + "/" + desk.score.wickets);
}`;

export const SIGNATURE_SAMPLE = `import { createHmac, timingSafeEqual } from "node:crypto";

export function isFromKrikbuzz(rawBody, header, secret) {
  const { t, v1 } = Object.fromEntries(header.split(",").map((p) => p.split("=")));
  if (Math.abs(Date.now() / 1000 - Number(t)) > 300) return false; // too old
  const mine = createHmac("sha256", secret).update(t + "." + rawBody).digest("hex");
  return v1?.length === mine.length && timingSafeEqual(Buffer.from(v1), Buffer.from(mine));
}`;

export const HOOK_SAMPLE = `POST /cricket HTTP/1.1
Krikbuzz-Event: wicket
Krikbuzz-Signature: t=1798300800,v1=5f2b8c...

{
  "id": "evt_4182",
  "event": "wicket",
  "at": "2026-12-27T10:00:00.000Z",
  "text": "Wicket! Karthik Adyar 24 (24), caught. CHC 38/3 (6.2)",
  "match": {
    "id": "demo", "title": "Krikbuzz Night League",
    "status": "live", "batting": "CHC", "bowling": "KOC",
    "score": { "runs": 38, "wickets": 3, "overs": "6.2" }
  },
  "ball": {
    "seq": 18231, "over": "6.2", "runs": 0,
    "batter": "Karthik Adyar", "bowler": "Subho Jadavpur",
    "wicket": { "kind": "caught", "fielder": "Rehan Tangra" }
  }
}`;
