// SQLite persistence (Node built-in node:sqlite). Workspaces are stored as strict typed JSON
// documents; snapshots and the event ledger are append-only, enforced by SQL triggers.
import { DatabaseSync } from "node:sqlite";
import fs from "node:fs";
import path from "node:path";
import type { EventType, LedgerEvent, Workspace } from "../engine/types";

export type DB = DatabaseSync;

export function openDb(file = process.env.DAPP_DB_PATH ?? "./data/dapp.sqlite"): DB {
  if (file !== ":memory:") fs.mkdirSync(path.dirname(path.resolve(file)), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec(`
    PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS workspaces (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      data TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS snapshots (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      workspace_id TEXT NOT NULL,
      label TEXT NOT NULL,
      data TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      workspace_id TEXT NOT NULL,
      type TEXT NOT NULL,
      actor TEXT NOT NULL,
      created_at TEXT NOT NULL,
      payload TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS events_ws ON events(workspace_id, type, id);
    CREATE TRIGGER IF NOT EXISTS events_no_update BEFORE UPDATE ON events BEGIN SELECT RAISE(ABORT, 'events ledger is append-only'); END;
    CREATE TRIGGER IF NOT EXISTS events_no_delete BEFORE DELETE ON events BEGIN SELECT RAISE(ABORT, 'events ledger is append-only'); END;
    CREATE TRIGGER IF NOT EXISTS snapshots_no_update BEFORE UPDATE ON snapshots BEGIN SELECT RAISE(ABORT, 'snapshots are immutable'); END;
    CREATE TRIGGER IF NOT EXISTS snapshots_no_delete BEFORE DELETE ON snapshots BEGIN SELECT RAISE(ABORT, 'snapshots are immutable'); END;
  `);
  return db;
}

export function listWorkspaces(db: DB) {
  return db.prepare("SELECT id, name, updated_at as updatedAt FROM workspaces ORDER BY updated_at DESC").all() as { id: string; name: string; updatedAt: string }[];
}

export function getWorkspace(db: DB, id: string): Workspace | null {
  const row = db.prepare("SELECT data FROM workspaces WHERE id = ?").get(id) as { data: string } | undefined;
  return row ? (JSON.parse(row.data) as Workspace) : null;
}

export function putWorkspace(db: DB, ws: Workspace) {
  db.prepare(
    "INSERT INTO workspaces (id, name, data, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET name = excluded.name, data = excluded.data, updated_at = excluded.updated_at",
  ).run(ws.id, ws.name, JSON.stringify(ws), ws.updatedAt);
}

export function appendEvent(db: DB, workspaceId: string, type: EventType, actor: string, payload: unknown): LedgerEvent {
  const createdAt = new Date().toISOString();
  const r = db.prepare("INSERT INTO events (workspace_id, type, actor, created_at, payload) VALUES (?, ?, ?, ?, ?)").run(workspaceId, type, actor, createdAt, JSON.stringify(payload));
  return { id: Number(r.lastInsertRowid), workspaceId, type, actor, createdAt, payload };
}

export function listEvents(db: DB, workspaceId: string, types?: string[]): LedgerEvent[] {
  const rows = (
    types && types.length
      ? db.prepare(`SELECT * FROM events WHERE workspace_id = ? AND type IN (${types.map(() => "?").join(",")}) ORDER BY id ASC`).all(workspaceId, ...types)
      : db.prepare("SELECT * FROM events WHERE workspace_id = ? ORDER BY id ASC").all(workspaceId)
  ) as any[];
  return rows.map((r) => ({ id: r.id, workspaceId: r.workspace_id, type: r.type, actor: r.actor, createdAt: r.created_at, payload: JSON.parse(r.payload) }));
}

export function createSnapshot(db: DB, ws: Workspace, label: string) {
  const createdAt = new Date().toISOString();
  const r = db.prepare("INSERT INTO snapshots (workspace_id, label, data, created_at) VALUES (?, ?, ?, ?)").run(ws.id, label, JSON.stringify(ws), createdAt);
  return { id: Number(r.lastInsertRowid), label, createdAt };
}

export function listSnapshots(db: DB, workspaceId: string) {
  return db.prepare("SELECT id, label, created_at as createdAt FROM snapshots WHERE workspace_id = ? ORDER BY id DESC").all(workspaceId) as { id: number; label: string; createdAt: string }[];
}

export function getSnapshot(db: DB, workspaceId: string, id: number): Workspace | null {
  const row = db.prepare("SELECT data FROM snapshots WHERE workspace_id = ? AND id = ?").get(workspaceId, id) as { data: string } | undefined;
  return row ? JSON.parse(row.data) : null;
}
