import { randomUUID } from "node:crypto";
import type { WebSocket } from "ws";
import type { Ball, ServerEvent } from "../../shared/types.ts";
import type { Db } from "../core/db.ts";
import { REPLAY_LIMIT, toBall, type Matches } from "../fan/matches.ts";
import type { Bus, BusEvent } from "./bus.ts";

interface Client {
  ws: WebSocket;
  lastSeq: number;
  live: boolean;
  alive: boolean;
  cheers: number;
}
interface Room {
  clients: Set<Client>;
  /** The newest balls, oldest first, with no gaps. Most reconnects are served from here. */
  ring: Ball[];
  last: number;
  filling?: Promise<void>;
  fans: Map<string, { n: number; at: number }>;
  /** Somebody came or went since this instance last told the others how many it has. */
  moved: boolean;
  /** The number of fans everyone here was last told. */
  told: number;
  /** Cheers from this instance's fans, waiting to be shared as one number. */
  cheers: number;
}

const RING = 1000;
const MAX_BUFFER = 1_000_000;
/** Cheers go out in batches, so a full stadium costs no more than a quiet one. */
const CHEER_MS = 500;
const CHEERS_PER_BATCH = 4;

export interface HubHooks {
  onBall?(ball: Ball): void;
  /** A match has its first fan on this instance. */
  onWatch?(matchId: string): void;
  onInnings?(matchId: string, fixture: number, innings: number): void;
}

/**
 * Holds the sockets of one server instance. The promise it keeps to each client:
 * balls arrive in seq order, with none missing and none repeated, replay before live.
 */
export class Hub {
  private rooms = new Map<string, Room>();
  private opening = new Map<string, Promise<Room>>();
  private id = randomUUID();
  private timers: NodeJS.Timeout[] = [];
  private starting?: Promise<void>;
  private stopping?: Promise<void>;
  private arrivals = 0;
  hooks: HubHooks = {};

  constructor(
    private db: Db,
    private matches: Matches,
    private bus: Bus,
    /** Where instances are put to sleep, this keeps ours awake until the promise is done. */
    private stayAwake: (work: Promise<void>) => void = () => {},
  ) {}

  get clientCount() {
    let n = 0;
    for (const r of this.rooms.values()) n += r.clients.size;
    return n;
  }

  private start() {
    this.arrivals++;
    this.starting ??= (async () => {
      await this.stopping;
      this.timers = [
        setInterval(() => void this.reconcile(), 1000),
        setInterval(() => this.heartbeat(), 25_000),
        setInterval(() => this.countFans(), 1000),
        setInterval(() => this.eachRoom((m, room) => room.clients.size && void this.sharePresence(m, room)), 10_000),
        setInterval(() => this.shareCheers(), CHEER_MS),
      ];
      await this.bus.start((e) => this.onEvent(e));
    })();
    return this.starting;
  }

  stop() {
    this.timers.forEach(clearInterval);
    this.timers = [];
    this.starting = undefined;
    for (const room of this.rooms.values()) for (const c of room.clients) c.ws.close(1001);
    this.rooms.clear();
    this.stopping = this.bus.stop().catch((err) => console.error("could not hang up:", err.message));
    return this.stopping;
  }

  /**
   * The last fan has left. If nobody comes in the next few seconds, hang up on the database. An instance that
   * fell asleep with its line open would keep it from the others.
   */
  private async windDown() {
    const { arrivals } = this;
    await new Promise((r) => setTimeout(r, 5000));
    if (this.arrivals === arrivals && !this.clientCount) await this.stop();
  }

  private room(matchId: string): Promise<Room> {
    const ready = this.rooms.get(matchId);
    if (ready) return Promise.resolve(ready);
    let opening = this.opening.get(matchId);
    if (!opening) {
      opening = (async () => {
        const m = await this.matches.row(matchId);
        const ring = await this.matches.ballsAfter(matchId, Math.max(m.fixture_start_seq - 1, m.last_seq - 400));
        const room: Room = {
          clients: new Set(),
          ring,
          last: ring.at(-1)?.seq ?? m.last_seq,
          fans: new Map(),
          moved: false,
          told: 0,
          cheers: 0,
        };
        this.rooms.set(matchId, room);
        return room;
      })().finally(() => this.opening.delete(matchId));
      this.opening.set(matchId, opening);
    }
    return opening;
  }

  /** since === null means "no replay, just go live". */
  async join(ws: WebSocket, matchId: string, since: number | null) {
    const client: Client = { ws, lastSeq: 0, live: false, alive: true, cheers: 0 };
    ws.on("pong", () => (client.alive = true));
    ws.on("message", (data) => {
      client.alive = true;
      const text = String(data);
      if (text.includes("ping")) this.send(client, JSON.stringify({ type: "pong" } satisfies ServerEvent));
      else if (text.includes("cheer") && client.cheers++ < CHEERS_PER_BATCH) {
        const room = this.rooms.get(matchId);
        if (room) room.cheers++;
      }
    });
    ws.on("error", () => ws.terminate());
    const left = new Promise<void>((done) =>
      ws.on("close", () => {
        const room = this.rooms.get(matchId);
        if (room?.clients.delete(client)) this.count(room);
        if (this.clientCount) done();
        else void this.windDown().then(done);
      }),
    );
    this.stayAwake(left);

    const starting = this.start();
    const room = await this.room(matchId);
    if (ws.readyState !== ws.OPEN) return; // left while we were looking up the match
    room.clients.add(client);
    this.count(room);
    if (room.clients.size === 1) this.hooks.onWatch?.(matchId);
    // Do not wait long for the listener: until it is up, polling covers for it.
    await Promise.race([starting, new Promise((r) => setTimeout(r, 1500))]);

    const from = since === null ? room.last : await this.startFrom(room, matchId, since);
    client.lastSeq = from;
    this.send(
      client,
      JSON.stringify({
        type: "hello",
        matchId,
        seq: room.last,
        replaying: Math.max(0, room.last - from),
      } satisfies ServerEvent),
    );
    this.send(client, JSON.stringify({ type: "presence", fans: this.fans(room) } satisfies ServerEvent));
    await this.catchUp(room, matchId, client);
  }

  /** Most people come back within minutes, and the room can place them without asking the database. */
  private startFrom(room: Room, matchId: string, since: number) {
    const near = since > 0 && since <= room.last && since >= room.last - REPLAY_LIMIT;
    return near ? since : this.matches.replayFrom(matchId, since);
  }

  /**
   * Sends everything after client.lastSeq, then flips the client to live. The final
   * check and the flip happen in one synchronous step, so no ball can slip between them.
   */
  private async catchUp(room: Room, matchId: string, client: Client) {
    client.live = false;
    while (client.ws.readyState === client.ws.OPEN) {
      const first = room.ring[0]?.seq ?? Infinity;
      if (client.lastSeq >= room.last || client.lastSeq + 1 >= first) {
        for (const ball of room.ring) if (ball.seq > client.lastSeq) this.sendBall(client, ball);
        if (client.lastSeq >= room.last) {
          client.live = true;
          this.send(client, JSON.stringify({ type: "live", seq: client.lastSeq } satisfies ServerEvent));
          return;
        }
      }
      const page = await this.matches.ballsAfter(matchId, client.lastSeq);
      for (const ball of page) this.sendBall(client, ball);
      if (!page.length) client.lastSeq = room.last; // nothing left to replay
    }
  }

  private sendBall(client: Client, ball: Ball) {
    if (ball.seq <= client.lastSeq) return;
    client.lastSeq = ball.seq;
    this.send(client, JSON.stringify(ball));
  }

  private send(client: Client, text: string) {
    if (client.ws.readyState !== client.ws.OPEN) return;
    // A phone on a dead network must not eat this server's memory. It will reconnect and replay.
    if (client.ws.bufferedAmount > MAX_BUFFER) return client.ws.terminate();
    client.ws.send(text);
  }

  private broadcast(room: Room, event: ServerEvent) {
    const text = JSON.stringify(event);
    for (const c of room.clients) this.send(c, text);
  }

  onEvent(e: BusEvent) {
    const room = this.rooms.get(e.m);
    if (!room) return;
    switch (e.k) {
      case "ball": {
        const ball = toBall(e.b);
        if (ball.seq === room.last + 1) this.pushBall(room, ball);
        else if (ball.seq > room.last) void this.fill(e.m, room);
        break;
      }
      case "commentary":
        for (const item of e.items) {
          const ball = room.ring.find((b) => b.seq === item.seq);
          if (ball) Object.assign(ball, { commentary: item.text, commentarySource: "ai" });
        }
        this.broadcast(room, { type: "commentary", items: e.items });
        break;
      case "edit": {
        const ball = toBall(e.b);
        const at = room.ring.findIndex((b) => b.seq === ball.seq);
        if (at >= 0) room.ring[at] = ball;
        this.broadcast(room, { type: "edit", ball });
        if (ball.commentarySource === "auto") this.hooks.onBall?.(ball); // its old AI line no longer fits
        break;
      }
      case "match":
        this.broadcast(room, { type: "match" });
        break;
      case "cheer":
        this.broadcast(room, { type: "cheer", n: e.n });
        break;
      case "chat":
        this.broadcast(room, { type: "chat", message: e.message });
        break;
      case "chat-hidden":
        this.broadcast(room, { type: "chat-hidden", id: e.id });
        break;
      case "over":
        this.broadcast(room, {
          type: "over",
          fixture: e.fixture,
          innings: e.innings,
          over: e.over,
          runs: e.runs,
          bucket: e.bucket,
        });
        break;
      case "innings":
        this.broadcast(room, { type: "innings", fixture: e.fixture, innings: e.innings, result: e.result ?? null });
        this.hooks.onInnings?.(e.m, e.fixture, e.innings);
        break;
      case "summary":
        this.broadcast(room, { type: "summary", fixture: e.fixture, innings: e.innings, summary: e.summary });
        break;
      case "presence":
        if (e.from !== this.id) room.fans.set(e.from, { n: e.n, at: Date.now() });
        break;
    }
  }

  private pushBall(room: Room, ball: Ball) {
    room.last = ball.seq;
    room.ring.push(ball);
    if (room.ring.length > RING) room.ring.splice(0, room.ring.length - RING);
    const text = JSON.stringify(ball);
    for (const c of room.clients) {
      if (!c.live || c.lastSeq !== ball.seq - 1) continue; // still replaying: catchUp will send it
      c.lastSeq = ball.seq;
      this.send(c, text);
    }
    if (ball.type === "ball") this.hooks.onBall?.(ball);
  }

  /** A notification went missing. Read the balls we lack, in order, from the database. */
  private fill(matchId: string, room: Room) {
    room.filling ??= (async () => {
      try {
        for (;;) {
          const page = await this.matches.ballsAfter(matchId, room.last);
          for (const ball of page) if (ball.seq === room.last + 1) this.pushBall(room, ball);
          if (page.length < 500) return;
        }
      } catch (err: any) {
        console.error("could not fill a gap, will retry:", err.message);
      } finally {
        room.filling = undefined;
      }
    })();
    return room.filling;
  }

  /** Belt and braces: catches lost notifications, and bowls if the simulator has stalled. */
  private async reconcile() {
    for (const [id, room] of this.rooms) {
      if (!room.clients.size) continue;
      try {
        const [m] = await this.db.query(
          "select last_seq, mode = 'auto' and clock_timestamp() > next_ball_at + interval '1200 milliseconds' as late from krikbuzz.matches where id = $1",
          [id],
        );
        if (!m) {
          this.rooms.delete(id); // deleted while people watched
          for (const c of room.clients) c.ws.close(4404, "No such match");
        } else if (m.last_seq > room.last) await this.fill(id, room);
        else if (m.late) await this.db.query("select krikbuzz.tick($1)", [id]);
      } catch (err: any) {
        console.error("reconcile failed:", err.message);
      }
    }
  }

  private heartbeat() {
    for (const room of this.rooms.values())
      for (const c of room.clients) {
        if (!c.alive) {
          c.ws.terminate();
          continue;
        }
        c.alive = false;
        c.ws.ping();
      }
  }

  private fans(room: Room) {
    let n = 0;
    for (const [from, f] of room.fans)
      if (Date.now() - f.at < 30_000) n += f.n;
      else room.fans.delete(from);
    return n;
  }

  private eachRoom(run: (matchId: string, room: Room) => void) {
    for (const [m, room] of this.rooms) run(m, room);
  }

  private count(room: Room) {
    room.moved = true;
    room.fans.set(this.id, { n: room.clients.size, at: Date.now() });
  }

  /** Once a second at most. Telling everyone about each arrival would drown a big room in its own headcount. */
  private countFans() {
    this.eachRoom((m, room) => {
      if (room.moved) void this.sharePresence(m, room);
      const fans = this.fans(room);
      if (fans === room.told) return;
      room.told = fans;
      this.broadcast(room, { type: "presence", fans });
    });
  }

  /** Repeated every 10 seconds, so an instance that vanished stops counting after 30. */
  private async sharePresence(m: string, room: Room) {
    this.count(room);
    room.moved = false;
    const n = room.clients.size;
    await Promise.all([
      this.bus.publish({ k: "presence", m, from: this.id, n }),
      // Studio may be answered by an instance with no sockets, so the count is kept in the database too.
      this.db.query(
        `insert into krikbuzz.presence (instance, match_id, fans) values ($1, $2, $3)
        on conflict (instance, match_id) do update set fans = excluded.fans, at = clock_timestamp()`,
        [this.id, m, n],
      ),
    ]).catch(() => {});
  }

  private shareCheers() {
    for (const [m, room] of this.rooms) {
      if (!room.cheers) continue;
      const n = room.cheers;
      room.cheers = 0;
      for (const c of room.clients) c.cheers = 0;
      void this.bus.publish({ k: "cheer", m, n }).catch(() => {});
    }
  }
}
