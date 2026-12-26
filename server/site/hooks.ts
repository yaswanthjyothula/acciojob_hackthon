import { createHmac, randomBytes } from "node:crypto";
import { lookup } from "node:dns";
import { request } from "node:https";
import { BlockList, isIP } from "node:net";
import { ballWords, chase } from "../../shared/cricket.ts";
import { HOOK_EVENTS, type Delivery, type Hook, type HookKind } from "../../shared/site.ts";
import type { Ball, Snapshot, User } from "../../shared/types.ts";
import type { Db } from "../core/db.ts";
import { HttpError } from "../core/errors.ts";
import type { Matches } from "../fan/matches.ts";
import { audit, matchAccess } from "../studio/access.ts";

const HOSTS: Record<HookKind, RegExp> = {
  slack: /^hooks\.slack(-gov)?\.com$/,
  discord: /^(\w+\.)?discord(app)?\.com$/,
  zapier: /^hooks\.zapier\.com$/,
  webhook: /^[^.]+(\.[^.]+)+$/,
};
const MOST = 10;
/** Minutes until each new try: about 20 hours in all. */
const RETRY = [1, 5, 30, 120, 360, 720];

// We send requests to addresses that strangers type in, so nothing inside our own network may be reached.
const inside = new BlockList();
for (const [net, bits] of [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["224.0.0.0", 3],
] as const)
  inside.addSubnet(net, bits, "ipv4");
for (const [net, bits] of [
  ["::", 128],
  ["::1", 128],
  ["fc00::", 7],
  ["fe80::", 10],
  ["ff00::", 8],
  ["64:ff9b::", 96],
] as const)
  inside.addSubnet(net, bits, "ipv6");
export const isInside = (ip: string) => inside.check(ip, isIP(ip) === 6 ? "ipv6" : "ipv4");

export interface Answer {
  code: number;
  text: string;
}
export type Send = (url: string, body: string, headers: Record<string, string>) => Promise<Answer>;
/** Checks the address at the moment of connecting, so a name can't be pointed somewhere else in between. Redirects aren't followed. */
export const post: Send = (url, body, headers) =>
  new Promise((done, fail) => {
    const req = request(
      url,
      {
        method: "POST",
        timeout: 5000,
        headers: {
          "content-type": "application/json",
          "content-length": Buffer.byteLength(body),
          "user-agent": "Krikbuzz-Webhooks/1",
          ...headers,
        },
        lookup: (host, options, reply) =>
          lookup(host, { ...options, all: true }, (err, found) => {
            if (err) return reply(err, "", 4);
            if (!found.length || found.some((a) => isInside(a.address)))
              return reply(new Error("That address is private"), "", 4);
            return options.all ? reply(null, found) : reply(null, found[0]!.address, found[0]!.family);
          }),
      },
      (res) => {
        let text = "";
        res
          .setEncoding("utf8")
          .on("data", (c: string) => {
            if (text.length < 300) text += c;
          })
          .on("end", () => done({ code: res.statusCode ?? 0, text: text.slice(0, 200) }))
          .on("error", fail);
      },
    );
    req
      .on("timeout", () => req.destroy(new Error("No answer in 5 seconds")))
      .on("error", fail)
      .end(body);
  });

const hide = (url: string) => {
  const u = new URL(url);
  return `${u.origin}/…${url.slice(-4)}`;
};

export class Hooks {
  constructor(
    private db: Db,
    private matches: Matches,
    private send: Send = post,
  ) {}

  async list(user: User): Promise<Hook[]> {
    const rows = await this.db.query(
      `select h.id, h.kind, h.url, h.match_id as "matchId", m.title as match, h.events, h.created_at as "createdAt",
        (select count(*) filter (where state = 'waiting')::int from krikbuzz.deliveries d where d.hook_id = h.id) as waiting,
        (select count(*) filter (where state = 'sent')::int from krikbuzz.deliveries d where d.hook_id = h.id) as sent,
        (select count(*) filter (where state = 'failed')::int from krikbuzz.deliveries d where d.hook_id = h.id) as failed
      from krikbuzz.hooks h left join krikbuzz.matches m on m.id = h.match_id where h.user_id = $1 order by h.created_at desc`,
      [user.id],
    );
    // The address itself lets anyone post to that channel, so it is never shown in full again.
    return rows.map((r) => ({ ...r, url: hide(r.url) })) as Hook[];
  }

  async create(user: User, body: any) {
    const kind = (Object.hasOwn(HOSTS, String(body.kind)) ? body.kind : "webhook") as HookKind;
    let url: URL;
    try {
      url = new URL(String(body.url));
    } catch {
      throw new HttpError(400, "Paste the whole address, starting with https.");
    }
    if (url.protocol !== "https:" || url.username || url.port)
      throw new HttpError(400, "The address must start with https and use the usual port.");
    if (!HOSTS[kind].test(url.hostname) || isIP(url.hostname.replace(/[[\]]/g, "")))
      throw new HttpError(
        400,
        kind === "webhook"
          ? "Use a public address with a name, like https://example.com/cricket."
          : `That isn't a ${kind[0]!.toUpperCase() + kind.slice(1)} webhook address.`,
      );
    const events = Array.isArray(body.events) ? HOOK_EVENTS.filter((e) => body.events.includes(e)) : [];
    if (!events.length) throw new HttpError(400, "Choose at least one event.");
    const match = body.matchId ? await matchAccess(this.db, user, String(body.matchId), "score") : null;
    const secret = `whsec_${randomBytes(24).toString("base64url")}`;
    const [row] = await this.db.query(
      `insert into krikbuzz.hooks (user_id, kind, url, secret, match_id, events) select $1, $2, $3, $4, $5, $6
      where (select count(*) from krikbuzz.hooks where user_id = $1) < ${MOST} returning id`,
      [user.id, kind, url.href, secret, match?.id ?? null, events],
    );
    if (!row) throw new HttpError(409, `You have ${MOST} connections. Disconnect one you no longer use.`);
    await audit(
      this.db,
      user,
      "hook",
      match?.id ?? null,
      `Connected ${kind === "webhook" ? "a webhook" : kind[0]!.toUpperCase() + kind.slice(1)}`,
    );
    return { id: row.id as string, secret };
  }
  private async mine(user: User, id: string) {
    const [h] = await this.db.query("select id, kind from krikbuzz.hooks where id::text = $1 and user_id = $2", [
      id,
      user.id,
    ]);
    if (!h) throw new HttpError(404, "There is no such connection.");
    return h;
  }
  async remove(user: User, id: string) {
    const h = await this.mine(user, id);
    await this.db.query("delete from krikbuzz.hooks where id = $1", [h.id]);
    await audit(
      this.db,
      user,
      "hook",
      null,
      `Disconnected ${h.kind === "webhook" ? "a webhook" : h.kind[0].toUpperCase() + h.kind.slice(1)}`,
    );
    return { ok: true };
  }
  async history(user: User, id: string): Promise<Delivery[]> {
    const h = await this.mine(user, id);
    return (await this.db.query(
      "select id, event, at, state, tries, code, ms, answer from krikbuzz.deliveries where hook_id = $1 order by id desc limit 30",
      [h.id],
    )) as unknown as Delivery[];
  }
  async test(user: User, id: string) {
    const h = await this.mine(user, id);
    const [d] = await this.db.query(
      "insert into krikbuzz.deliveries (hook_id, event, match_id) values ($1, 'test', 'demo') returning id",
      [h.id],
    );
    await this.deliver(d!.id);
    return (await this.db.query("select state, code, answer from krikbuzz.deliveries where id = $1", [d!.id]))[0]!;
  }

  /** Sends whatever is due. Two servers never pick the same row, and a server that dies mid-way only delays it. */
  async deliver(only: number | null = null): Promise<number> {
    const due = await this.db.query(
      `update krikbuzz.deliveries d set tries = d.tries + 1, next_try = clock_timestamp() + interval '1 minute'
      from krikbuzz.hooks h where h.id = d.hook_id and d.id in (select id from krikbuzz.deliveries where state = 'waiting' and ($1::bigint is null or id = $1) and (next_try <= clock_timestamp() or id = $1)
        order by id limit 25 for update skip locked)
      returning d.id, d.event, d.match_id, d.seq, d.at, d.tries, h.kind, h.url, h.secret`,
      [only],
    );
    await Promise.all(due.map((d) => this.one(d)));
    return due.length;
  }
  private async one(d: Record<string, any>) {
    const start = Date.now();
    let answer: Answer;
    try {
      const message = await this.message(d);
      if (!message) return void (await this.db.query("delete from krikbuzz.deliveries where id = $1", [d.id])); // the scorer took that ball back
      const body = JSON.stringify(
        d.kind === "slack"
          ? {
              text:
                message.text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;") +
                ` <${message.match.url}|Open the match>`,
            }
          : d.kind === "discord"
            ? { content: `${message.text}\n${message.match.url}`, allowed_mentions: { parse: [] } }
            : message,
      );
      const t = Math.floor(start / 1000);
      const v1 = createHmac("sha256", d.secret).update(`${t}.${body}`).digest("hex");
      answer = await this.send(
        d.url,
        body,
        d.kind === "webhook" || d.kind === "zapier"
          ? { "krikbuzz-signature": `t=${t},v1=${v1}`, "krikbuzz-event": d.event }
          : {},
      );
    } catch (err: any) {
      answer = { code: 0, text: err.message ?? "Couldn't connect" };
    }
    const ok = answer.code >= 200 && answer.code < 300;
    const over = d.event === "test" || d.tries > RETRY.length;
    await this.db.query(
      `update krikbuzz.deliveries set state = $2, code = $3, ms = $4, answer = $5, next_try = clock_timestamp() + make_interval(mins => $6) where id = $1`,
      [
        d.id,
        ok ? "sent" : over ? "failed" : "waiting",
        answer.code || null,
        Date.now() - start,
        ok ? null : answer.code ? `Answered ${answer.code}` : answer.text.slice(0, 120),
        RETRY[Math.min(d.tries, RETRY.length) - 1],
      ],
    );
  }

  /** The same facts for every app. Slack and Discord get the sentence; programs get everything. */
  private async message(d: Record<string, any>) {
    const [site] = await this.db.query("select value from krikbuzz.config where key = 'site_url'");
    const snap: Snapshot = await this.matches.snapshot(d.match_id);
    const m = snap.match;
    const ball =
      d.seq && (d.event === "wicket" || d.event === "over")
        ? ((await this.matches.ballsAfter(d.match_id, d.seq - 1, 1))[0] ?? null)
        : null;
    if (
      (d.event === "wicket" || d.event === "over") &&
      (!ball ||
        ball.type === "undo" ||
        (
          await this.db.query("select 1 from krikbuzz.balls where match_id = $1 and seq = $2 and undone", [
            d.match_id,
            d.seq,
          ])
        ).length)
    )
      return null;
    return {
      id: `evt_${d.id}`,
      event: d.event as string,
      at: new Date(d.at).toISOString(),
      text: say(d.event, snap, ball),
      match: {
        id: m.id,
        title: m.title,
        url: `${site?.value ?? "http://localhost:5173"}/match/${m.id}`,
        status: m.status,
        batting: m.batting.short,
        bowling: m.bowling.short,
        score: ball?.score ?? m.score,
        result: m.result,
      },
      ball: ball && {
        seq: ball.seq,
        over: ball.overText,
        batter: ball.batter.name,
        bowler: ball.bowler.name,
        runs: ball.runs,
        what: ballWords(ball),
        wicket: ball.isWicket ? { kind: ball.wicketKind, out: ball.out?.name, fielder: ball.fielder } : null,
      },
    };
  }
}

export function say(event: string, { match: m, innings }: Snapshot, b: Ball | null): string {
  const s = b?.score ?? m.score;
  const at = `${b?.batting ?? m.batting.short} ${s.runs}/${s.wickets} (${s.overs})`;
  if (event === "test") return `Krikbuzz Live is connected. Right now in ${m.title}: ${at}.`;
  if (event === "wicket" && b)
    return `Wicket! ${b.out!.name}${b.out!.id === b.batter.id ? ` ${b.batter.runs} (${b.batter.balls})` : ""}, ${b.wicketKind}. ${at}`;
  if (event === "over" && b) {
    const c = chase(s, m.overs);
    return `End of over ${b.over}. ${at}${c?.need ? `, need ${c.need} off ${c.ballsLeft}` : ""}`;
  }
  if (event === "result") return `${m.result ?? "The match is over"}. ${m.title}`;
  const first = innings[0];
  return first
    ? `Innings break. ${first.batting.short} ${first.score.runs}/${first.score.wickets}. ${first.bowling.short} need ${first.score.runs + 1} to win.`
    : `Innings break in ${m.title}.`;
}
