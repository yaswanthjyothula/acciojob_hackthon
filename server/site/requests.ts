import { SignJWT, jwtVerify } from "jose";
import { DEMO_SIZES, DEMO_USES, type EmailChoices, type InboxItem, type RequestKind } from "../../shared/site.ts";
import type { User } from "../../shared/types.ts";
import type { Auth } from "../core/auth.ts";
import type { Db } from "../core/db.ts";
import { HttpError } from "../core/errors.ts";
import { mask } from "../studio/people.ts";
import { audit } from "../studio/access.ts";
import { whole } from "../studio/input.ts";

const bad = (message: string): never => { throw new HttpError(400, message); };
const text = (v: unknown, max: number, what: string, optional = false) => {
  const s = typeof v === "string" ? v.trim() : "";
  if (!s && !optional) bad(`Enter ${what}.`);
  return s.length > max ? bad(`Keep ${what} under ${max} characters.`) : s;
};
const address = (v: unknown) => { const s = text(v, 200, "your email address").toLowerCase(); return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s) ? s : bad("Enter a valid email address."); };
const oneOf = (list: readonly string[], v: unknown, what: string) => (list.includes(v as string) ? (v as string) : bad(`Choose ${what}.`));

/** Demos are half an hour, on weekdays, from 10:00 to 17:30 in India, up to three weeks ahead. */
export function isDemoSlot(at: Date, now = Date.now()) {
  const india = new Date(at.getTime() + 5.5 * 3_600_000), day = india.getUTCDay(), minutes = india.getUTCHours() * 60 + india.getUTCMinutes();
  return at.getTime() > now + 3_600_000 && at.getTime() < now + 22 * 86_400_000 && day > 0 && day < 6 && minutes >= 600 && minutes <= 1050 && minutes % 30 === 0 && at.getTime() % 60_000 === 0;
}

/** What people send from the public pages. There is no email service: Studio's Inbox is where it all arrives. */
export class Requests {
  constructor(private db: Db, private auth: Auth) {}

  async send(kind: RequestKind, b: any): Promise<{ id: number }> {
    const email = address(b.email), name = text(b.name, 80, "your name", kind === "reset" || kind === "report");
    let slot: string | null = null;
    const detail: Record<string, string> = {};
    if (kind === "demo") {
      const at = new Date(String(b.slot ?? ""));
      if (Number.isNaN(at.getTime()) || !isDemoSlot(at)) bad("Pick one of the free times.");
      slot = at.toISOString();
      Object.assign(detail, { Time: slot, Size: oneOf(DEMO_SIZES, b.size, "how many of you there are"), "Wants it for": oneOf(DEMO_USES, b.use, "what you want to do") });
    }
    if (kind !== "reset") { const message = text(b.message, 2000, "a message", kind === "demo"); if (message) detail[kind === "report" ? "What they found" : "Message"] = message; }
    const [row] = await this.db.query("insert into krikbuzz.requests (kind, name, email, detail, slot) values ($1, $2, $3, $4, $5) on conflict do nothing returning id", [kind, name, email, JSON.stringify(detail), slot]);
    if (!row) throw new HttpError(409, "Somebody has just taken that time. Pick another one.");
    return { id: row.id };
  }
  taken = async () => (await this.db.query("select slot from krikbuzz.requests where kind = 'demo' and not done and slot > now()")).map((r) => new Date(r.slot).toISOString());

  async list(user: User, done: boolean): Promise<InboxItem[]> {
    const rows = await this.db.query(`select r.id, r.kind, r.at, r.name, r.email, r.detail, r.done, u.id as "userId" from krikbuzz.requests r
      left join krikbuzz.users u on u.email = r.email and not u.shared where r.done = $1 order by r.id desc limit 100`, [done]);
    return rows.map((r) => (user.role === "owner" ? r : { ...r, email: mask(r.email) })) as InboxItem[];
  }
  async close(user: User, id: number, done: boolean) {
    // Reopening a booking can clash with a newer one for the same time, and then it stays closed.
    const [r] = await this.db.query("update krikbuzz.requests set done = $2 where id = $1 returning kind", [whole(id, 1, Number.MAX_SAFE_INTEGER, "id"), done]).catch(() => { throw new HttpError(409, "Someone else has booked that time since."); });
    if (!r) throw new HttpError(404, "There is no such request.");
    await audit(this.db, user, "inbox", null, `${done ? "Closed" : "Reopened"} a ${r.kind === "reset" ? "password" : r.kind} request`);
    return { ok: true };
  }

  /** Signed in, or holding the signed link from an email. */
  private async whose(user: User | null, token: unknown) {
    if (typeof token === "string" && token) {
      const claim = await jwtVerify(token, await this.auth.key(), { algorithms: ["HS256"], audience: "email" }).then((r) => r.payload, () => null);
      return claim?.sub ?? bad("That link isn't complete. Open it again from the email, or log in.");
    }
    return user ? user.email : null;
  }
  async choices(user: User | null, token: unknown): Promise<EmailChoices & { email: string }> {
    const email = await this.whose(user, token);
    if (!email) throw new HttpError(401, "Log in to see your choices.");
    const [row] = await this.db.query("select product, changelog from krikbuzz.email_choices where email = $1", [email]);
    return { email, product: row?.product ?? false, changelog: row?.changelog ?? false };
  }
  async choose(user: User | null, b: any) {
    const email = await this.whose(user, b.token);
    if (!email) throw new HttpError(401, "Log in to change your choices.");
    await this.db.query(`insert into krikbuzz.email_choices (email, product, changelog) values ($1, $2, $3)
      on conflict (email) do update set product = excluded.product, changelog = excluded.changelog, at = now()`, [email, b.product === true, b.changelog === true]);
    return this.choices(user, b.token);
  }
  /** Anyone may stop emails to an address. Only its owner can start them. The answer never says whether we know it. */
  async stop(b: any) {
    await this.db.query("update krikbuzz.email_choices set product = false, changelog = false, at = now() where email = $1", [address(b.email)]);
    return { product: false, changelog: false };
  }
  /** Goes at the end of every email, so nobody has to log in to unsubscribe. */
  unsubscribeToken = async (email: string) => new SignJWT({}).setProtectedHeader({ alg: "HS256" }).setSubject(email).setAudience("email").sign(await this.auth.key());
}
