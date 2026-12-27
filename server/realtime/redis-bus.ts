import { randomUUID } from "node:crypto";
import { createClient } from "redis";
import { CHANNEL, type Bus, type BusEvent } from "./bus.ts";

const LOCK = `${CHANNEL}:relay`;
const LEASE_MS = 6000;

/**
 * Fan-out through Redis pub/sub, for many server instances. Postgres still announces each
 * ball, but only one instance listens to it: whoever holds a short lease in Redis relays
 * every event to the rest. If that instance dies, another takes over when the lease runs out,
 * and the hub's own catch-up from the database covers the seconds in between.
 */
export class RedisBus implements Bus {
  healthy = false;
  relaying = false;
  private id = randomUUID();
  private pub: ReturnType<typeof createClient>;
  private sub: ReturnType<typeof createClient>;
  private timer?: NodeJS.Timeout;

  constructor(
    private source: Bus,
    url: string,
  ) {
    this.pub = createClient({ url });
    this.sub = this.pub.duplicate();
    for (const c of [this.pub, this.sub])
      c.on("error", (err) => {
        this.healthy = false;
        console.error("redis:", err.message);
      });
    this.sub.on("ready", () => (this.healthy = true));
  }

  async start(onEvent: (e: BusEvent) => void) {
    await Promise.all([this.pub, this.sub].map((c) => (c.isOpen ? null : c.connect())));
    await this.sub.subscribe(CHANNEL, (text) => onEvent(JSON.parse(text)));
    await this.lead();
    this.timer = setInterval(() => void this.lead().catch((err) => console.error("relay:", err.message)), LEASE_MS / 3);
  }

  private async lead() {
    if (this.relaying) {
      const mine = await this.pub.eval(
        "if redis.call('get', KEYS[1]) == ARGV[1] then return redis.call('pexpire', KEYS[1], ARGV[2]) end return 0",
        { keys: [LOCK], arguments: [this.id, String(LEASE_MS)] },
      );
      if (!mine) {
        this.relaying = false;
        await this.source.stop();
      }
    } else if (await this.pub.set(LOCK, this.id, { condition: "NX", expiration: { type: "PX", value: LEASE_MS } })) {
      this.relaying = true;
      await this.source.start((e) => void this.publish(e).catch((err) => console.error("relay:", err.message)));
    }
  }

  async publish(e: BusEvent) {
    if (!this.pub.isOpen) await this.pub.connect();
    await this.pub.publish(CHANNEL, JSON.stringify(e));
  }

  async stop() {
    clearInterval(this.timer);
    this.healthy = false;
    if (this.relaying) {
      this.relaying = false;
      await this.source.stop();
      await this.pub
        .eval("if redis.call('get', KEYS[1]) == ARGV[1] then return redis.call('del', KEYS[1]) end return 0", {
          keys: [LOCK],
          arguments: [this.id],
        })
        .catch(() => {});
    }
    if (this.sub.isOpen) await this.sub.unsubscribe(CHANNEL).catch(() => {});
  }

  async close() {
    await this.stop();
    for (const c of [this.pub, this.sub]) if (c.isOpen) c.destroy();
  }
}
