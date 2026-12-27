import * as webpush from "web-push";
import type { Ball } from "../../shared/types.ts";
import type { Db } from "../core/db.ts";
import { HttpError, reason } from "../core/errors.ts";
import type { Body } from "../core/http.ts";

// We make requests to whatever endpoint a browser registers, so only real push services are accepted.
const SERVICES = /(^|\.)(googleapis\.com|push\.services\.mozilla\.com|notify\.windows\.com|push\.apple\.com)$/;

export class Push {
  private keys?: Promise<{ publicKey: string; privateKey: string }>;
  constructor(private db: Db) {}

  /** Made once, on first use, and kept in the database. */
  private vapid() {
    this.keys ??= (async () => {
      await this.db.query("insert into krikbuzz.config (key, value) values ('vapid', $1) on conflict do nothing", [
        JSON.stringify(webpush.generateVAPIDKeys()),
      ]);
      const [row] = await this.db.query("select value from krikbuzz.config where key = 'vapid'");
      return JSON.parse(row!.value);
    })().catch((err) => {
      this.keys = undefined;
      throw err;
    });
    return this.keys;
  }

  publicKey = async () => (await this.vapid()).publicKey;

  async subscribe(matchId: string, body: Body) {
    const { endpoint, keys } = (body.subscription ?? {}) as { endpoint?: unknown; keys?: Body };
    const url = URL.parse(String(endpoint));
    const host = url?.protocol === "https:" && !url.port ? url.hostname : "";
    if (!SERVICES.test(host) || typeof keys?.p256dh !== "string" || typeof keys?.auth !== "string")
      throw new HttpError(400, "This browser's notification details aren't valid.");
    // Alerts last for this match only: the one being played, or the next one if it hasn't started.
    const [row] = await this.db.query(
      `insert into krikbuzz.push_subscriptions (endpoint, p256dh, auth, match_id, until_fixture)
      select $1, $2, $3, m.id, n.fixture from krikbuzz.matches m
      cross join lateral krikbuzz.next_over(m) n where m.id = $4
      on conflict (endpoint, match_id) do update set until_fixture = excluded.until_fixture
      returning until_fixture as fixture`,
      [endpoint, keys.p256dh, keys.auth, matchId],
    );
    if (!row) throw new HttpError(404, "There is no match with that id.");
    return { subscribed: true, fixture: row.fixture };
  }

  async unsubscribe(matchId: string, body: Body) {
    await this.db.query("delete from krikbuzz.push_subscriptions where endpoint = $1 and match_id = $2", [
      String(body.endpoint ?? ""),
      matchId,
    ]);
    return { subscribed: false };
  }

  async wicket(b: Ball) {
    const subs = await this.db.query(
      "select * from krikbuzz.push_subscriptions where match_id = $1 and until_fixture >= $2 limit 500",
      [b.matchId, b.fixture],
    );
    if (!subs.length) return 0;
    const { publicKey, privateKey } = await this.vapid();
    const facing = b.out!.id === b.batter.id;
    const payload = JSON.stringify({
      title: `Wicket! ${b.batting} ${b.score.runs}/${b.score.wickets}`,
      body: facing
        ? `${b.batter.name} ${b.wicketKind} for ${b.batter.runs} off ${b.batter.balls}. Bowler: ${b.bowler.name}.`
        : `${b.out!.name} run out by ${b.fielder}.`,
      tag: `wicket-${b.matchId}`,
      url: `/match/${b.matchId}`,
    });
    const sent = await Promise.all(
      subs.map(async (s) => {
        try {
          await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload, {
            vapidDetails: { subject: "https://github.com/yaswanthjyothula/acciojob_hackthon", publicKey, privateKey },
            TTL: 60,
            timeout: 5000,
          });
          return 1;
        } catch (err) {
          const status = err instanceof webpush.WebPushError ? err.statusCode : 0;
          // This browser has gone for good, so forget it in every match.
          if (status === 404 || status === 410)
            await this.db.query("delete from krikbuzz.push_subscriptions where endpoint = $1", [s.endpoint]);
          else console.error("push failed:", status || reason(err));
          return 0;
        }
      }),
    );
    return sent.reduce((a: number, n) => a + n, 0);
  }
}
