import { expect, it } from "vitest";
import { openDb } from "../../server/core/db.ts";
import { migrate } from "../../server/core/local-db.ts";
import { createServer } from "../../server/index.ts";
import { PgBus } from "../../server/realtime/bus.ts";
import { bowl, Fan, noLlm, range, until } from "../helpers.ts";

const url = process.env.TEST_DATABASE_URL;

/**
 * The way a ball travels on the live site: a real Postgres, its own driver, LISTEN and NOTIFY.
 * Runs in CI. Set TEST_DATABASE_URL to run it on your machine. It makes a database for itself and removes it.
 */
it.skipIf(!url)(
  "two instances hear every ball from a real Postgres, even after it hangs up on them",
  async () => {
    const name = `krikbuzz_test_${process.pid}`;
    const home = openDb(url);
    await home.query(`create database ${name}`);
    const address = new URL(url!);
    address.pathname = name;
    const db = openDb(address.href);
    await migrate((sql) => db.query(sql));
    await db.query("update krikbuzz.matches set next_ball_at = now() + interval '1 day'");
    await bowl(db, 5);

    const up = async () => {
      const bus = new PgBus(db, address.href);
      const s = createServer({ db, bus, llm: noLlm });
      await new Promise<void>((r) => s.server.listen(0, r));
      return { ...s, bus, ws: `ws://127.0.0.1:${(s.server.address() as any).port}/ws?matchId=demo&since=2` };
    };
    const instances = [await up(), await up()];
    const fans = instances.map((i) => new Fan(i.ws));
    await Promise.all(fans.map((f) => f.live()));
    await until(() => instances.every((i) => i.bus.healthy));
    await bowl(db, 6);
    await Promise.all(fans.map((f) => f.until((x) => x.seqs.length === 9)));

    await db.query("select pg_terminate_backend(pid) from pg_stat_activity where query = 'listen krikbuzz'");
    await until(() => instances.every((i) => !i.bus.healthy));
    let said = 0;
    const chat = () => {
      const message = { id: ++said, userId: "1", name: "Asha", text: "Hello", at: new Date().toISOString() };
      return instances[0]!.bus.publish({ k: "chat", m: "demo", message });
    };
    const chats = (f: Fan) => f.events.filter((e) => e.type === "chat").map((e) => e.message.id);
    await bowl(db, 3); // nobody is listening, so these are found by looking
    await chat();
    await Promise.all(fans.map((f) => f.until((x) => x.seqs.length === 12 && chats(x).length === 1)));
    await until(() => instances.every((i) => i.bus.healthy));

    // A line that looks open but has gone quiet. The instances notice, and ask for a new one.
    const lines = instances.map((i) => (i.bus as any).client);
    await Promise.all(lines.map((line) => line.query("unlisten *")));
    while (instances.some((i, n) => (i.bus as any).client === lines[n])) {
      await chat();
      await new Promise((r) => setTimeout(r, 400));
    }
    await until(() => instances.every((i) => i.bus.healthy));
    const t = Date.now();
    await chat();
    await Promise.all(fans.map((f) => f.until((x) => chats(x).length === said)));
    expect(Date.now() - t).toBeLessThan(400); // heard, not read
    for (const f of fans) expect(chats(f)).toEqual(range(1, said));
    await bowl(db, 2);
    await Promise.all(fans.map((f) => f.until((x) => x.seqs.length === 14)));
    for (const f of fans) expect(f.seqs).toEqual(range(3, 16));

    fans.forEach((f) => f.close());
    for (const i of instances) {
      await i.hub.stop();
      i.server.close();
    }
    await db.close();
    await home.query(`drop database ${name}`);
    await home.close();
  },
  30_000,
);
