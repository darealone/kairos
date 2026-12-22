// In-memory stand-in for src/server/db.ts, used by the static demo build only.
// Same function signatures; everything is cloned on the way in and out, like the JSON rows in SQLite.
import type { EventType, LedgerEvent, Workspace } from "../../engine/types";

export interface DB {
  workspaces: Map<string, Workspace>;
  events: LedgerEvent[];
  snapshots: { id: number; workspaceId: string; label: string; createdAt: string; data: Workspace }[];
}

export const openDb = (): DB => ({ workspaces: new Map(), events: [], snapshots: [] });

export const listWorkspaces = (db: DB) =>
  [...db.workspaces.values()].map(({ id, name, updatedAt }) => ({ id, name, updatedAt })).sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1));

export function getWorkspace(db: DB, id: string): Workspace | null {
  const ws = db.workspaces.get(id);
  return ws ? structuredClone(ws) : null;
}

export function putWorkspace(db: DB, ws: Workspace) {
  db.workspaces.set(ws.id, structuredClone(ws));
}

export function appendEvent(db: DB, workspaceId: string, type: EventType, actor: string, payload: unknown): LedgerEvent {
  const event = { id: db.events.length + 1, workspaceId, type, actor, createdAt: new Date().toISOString(), payload: structuredClone(payload) } as LedgerEvent;
  db.events.push(event);
  return structuredClone(event);
}

export const listEvents = (db: DB, workspaceId: string, types?: string[]): LedgerEvent[] =>
  structuredClone(db.events.filter((e) => e.workspaceId === workspaceId && (!types?.length || types.includes(e.type))));

export function createSnapshot(db: DB, ws: Workspace, label: string) {
  const snap = { id: db.snapshots.length + 1, label, createdAt: new Date().toISOString() };
  db.snapshots.push({ ...snap, workspaceId: ws.id, data: structuredClone(ws) });
  return snap;
}

export const listSnapshots = (db: DB, workspaceId: string) =>
  db.snapshots.filter((s) => s.workspaceId === workspaceId).map(({ id, label, createdAt }) => ({ id, label, createdAt })).reverse();

export function getSnapshot(db: DB, workspaceId: string, id: number): Workspace | null {
  const s = db.snapshots.find((x) => x.workspaceId === workspaceId && x.id === id);
  return s ? structuredClone(s.data) : null;
}
