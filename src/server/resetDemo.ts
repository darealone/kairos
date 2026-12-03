// Re-seeds the canonical demo workspace. Snapshots and the event ledger are append-only and are kept.
import { demoWorkspace } from "../engine/seed";
import { appendEvent, openDb, putWorkspace } from "./db";
import { syncTriggerEvents } from "./sync";

const db = openDb();
const ws = demoWorkspace();
ws.updatedAt = new Date().toISOString();
putWorkspace(db, ws);
appendEvent(db, ws.id, "audit.change", "cli", { rationale: "Demo workspace reset from CLI", changes: [] });
syncTriggerEvents(db, ws);
console.log(`Demo workspace ${ws.id} reset.`);
