import { expect, it } from "vitest";
import { createServer } from "../../server/index.ts";
import { RedisBus } from "../../server/realtime/redis-bus.ts";
import { bowl, Fan, freshDb, LiteBus, noLlm, range, until } from "../helpers.ts";

const url = process.env.REDIS_URL;

/** Runs in CI, where a real Redis is available. Set REDIS_URL to run it on your machine. */
it.skipIf(!url)(
  "two instances share balls through Redis, and one takes over when the other dies",
  async () => {
    const { lite, db } = await freshDb();
    await db.query("update krikbuzz.matches set next_ball_at = now() + interval '1 day'");
    await bowl(db, 5);
    const up = async () => {
      const bus = new RedisBus(new LiteBus(lite, db), url!);
      const s = createServer({ db, bus, llm: noLlm });
      await new Promise<void>((r) => s.server.listen(0, r));
      return { ...s, bus, ws: `ws://127.0.0.1:${(s.server.address() as any).port}/ws?matchId=demo&since=5` };
    };
    const a = await up();
    const b = await up();
    const first = new Fan(a.ws);
    await first.live();
    const second = new Fan(b.ws);
    await second.live();
    expect([a.bus.relaying, b.bus.relaying]).toEqual([true, false]); // one database listener, not two

    await bowl(db, 6);
    await Promise.all([first, second].map((f) => f.until((x) => x.seqs.length === 6)));
    expect(second.seqs).toEqual(range(6, 11));

    await a.hub.stop();
    await a.bus.close();
    await until(() => b.bus.relaying, 9000);
    await bowl(db, 3);
    await second.until((f) => f.seqs.length === 9);
    expect(second.seqs).toEqual(range(6, 14));
    second.close();
    await b.hub.stop();
    await b.bus.close();
    a.server.close();
    b.server.close();
  },
  30_000,
);
