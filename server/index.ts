import { createServer as createHttpServer } from "node:http";
import { WebSocketServer } from "ws";
import { Commentator } from "./ai/commentary.ts";
import { askJson, rememberGatewayToken, type Llm } from "./ai/llm.ts";
import { metered } from "./ai/meter.ts";
import { summarise, summariseMissed } from "./ai/summary.ts";
import { createApp } from "./app.ts";
import { Auth } from "./core/auth.ts";
import type { Db } from "./core/db.ts";
import { limiter } from "./core/http.ts";
import { Matches } from "./fan/matches.ts";
import { Push } from "./fan/push.ts";
import type { Bus } from "./realtime/bus.ts";
import { Hub } from "./realtime/hub.ts";
import type { Send } from "./site/hooks.ts";

export function createServer({
  db,
  bus,
  llm: model = askJson,
  send,
  web,
  stayAwake,
}: {
  db: Db;
  bus: Bus;
  llm?: Llm;
  send?: Send;
  web?: typeof fetch;
  stayAwake?: (work: Promise<void>) => void;
}) {
  const llm = metered(db, model);
  const matches = new Matches(db);
  const hub = new Hub(db, matches, bus, stayAwake);
  const commentator = new Commentator(db, bus, llm);
  const summaryFailed = (err: Error) => console.error("summary failed:", err.message);
  hub.hooks = {
    onBall: (ball) => commentator.onBall(ball),
    onWatch: (id) => {
      commentator.onWatch(id);
      void summariseMissed(db, matches, bus, llm, id).catch(summaryFailed);
    },
    onInnings: (m, fixture, innings) => void summarise(db, matches, bus, llm, m, fixture, innings).catch(summaryFailed),
  };

  const app = createApp({
    db,
    matches,
    bus,
    llm,
    auth: new Auth(db),
    push: new Push(db),
    limit: limiter(db),
    send,
    web,
  });
  const server = createHttpServer(app);
  const wss = new WebSocketServer({ noServer: true, maxPayload: 4096, perMessageDeflate: false });

  server.on("upgrade", (req, socket, head) => {
    socket.on("error", () => socket.destroy());
    const url = new URL(req.url ?? "/", "http://localhost");
    rememberGatewayToken(req.headers["x-vercel-oidc-token"] as string | undefined);
    if (!["/ws", "/api/ws", "/api/server"].includes(url.pathname.replace(/\/$/, "")))
      return void socket.end("HTTP/1.1 404 Not Found\r\n\r\n");
    wss.handleUpgrade(req, socket, head, (ws) => {
      const raw = url.searchParams.get("since");
      const since = raw === null || raw === "" ? null : Math.max(0, Math.floor(Number(raw)) || 0);
      hub.join(ws, url.searchParams.get("matchId") || "demo", since).catch((err) => {
        console.error("could not join:", err.message);
        ws.close(err.status === 404 ? 4404 : 1011, err.status === 404 ? "No such match" : "Try again");
      });
    });
  });
  return { server, hub, app, matches, commentator };
}
