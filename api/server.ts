import { getDb } from "../server/db.ts";
import { createServer } from "../server/index.ts";
import { chooseBus } from "../server/realtime/choose-bus.ts";

const db = getDb();
export default createServer({ db, bus: chooseBus(db) }).server;
