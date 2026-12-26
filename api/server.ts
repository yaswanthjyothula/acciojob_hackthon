import { createServer } from "../server/index.ts";
import { getDb, sessionUrl } from "../server/db.ts";
import { PgBus } from "../server/realtime/bus.ts";

const db = getDb();
export default createServer({ db, bus: new PgBus(db, sessionUrl()!) }).server;
