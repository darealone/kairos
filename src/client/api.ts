import type { GovernedChange } from "../engine/governance";
import type { LedgerEvent, Workspace } from "../engine/types";

export function getActor(): string {
  try {
    return localStorage.getItem("dapp.actor") || "operator";
  } catch {
    return "operator";
  }
}
export function setActor(a: string) {
  try {
    localStorage.setItem("dapp.actor", a);
  } catch {
    /* storage unavailable */
  }
}

export class ApiError extends Error {
  constructor(
    public status: number,
    public body: any,
  ) {
    super(body?.message || body?.error || `HTTP ${status}`);
  }
}

/** Static demo build (`npm run build:demo`): no server, data lives in memory and resets on reload. */
export const IS_DEMO = import.meta.env.MODE === "demo";

async function req<T>(method: string, path: string, body?: unknown): Promise<T> {
  if (import.meta.env.MODE === "demo") {
    const { handle } = await import("./demo/backend");
    const r = handle(method, path, body, getActor());
    if (r.status >= 400) throw new ApiError(r.status, r.body);
    return r.body as T;
  }
  const res = await fetch(path, {
    method,
    headers: { "content-type": "application/json", "x-dapp-actor": getActor() },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  const data = text ? (res.headers.get("content-type")?.includes("json") ? JSON.parse(text) : text) : null;
  if (!res.ok) throw new ApiError(res.status, data);
  return data as T;
}

export const api = {
  health: () => req<{ ok: boolean; llmConfigured: boolean; model: string }>("GET", "/api/health"),
  list: () => req<{ id: string; name: string; updatedAt: string }[]>("GET", "/api/workspaces"),
  get: (id: string) => req<Workspace>("GET", `/api/workspaces/${id}`),
  create: (body: unknown) => req<Workspace>("POST", "/api/workspaces", body),
  save: (ws: Workspace, rationale?: string) =>
    req<{ workspace: Workspace; fired: LedgerEvent[]; auditedChanges: number }>("PUT", `/api/workspaces/${ws.id}`, { workspace: ws, rationale }),
  events: (id: string, types?: string[]) => req<LedgerEvent[]>("GET", `/api/workspaces/${id}/events${types ? `?type=${types.join(",")}` : ""}`),
  postEvent: (id: string, type: string, payload: unknown) => req<LedgerEvent>("POST", `/api/workspaces/${id}/events`, { type, payload }),
  readings: (id: string, readings: { signpostId: string; period: string; value: number }[], source: "manual" | "csv") =>
    req<{ accepted: number; rejected: { reason: string }[]; fired: LedgerEvent[] }>("POST", `/api/workspaces/${id}/readings`, { readings, source }),
  snapshots: (id: string) => req<{ id: number; label: string; createdAt: string }[]>("GET", `/api/workspaces/${id}/snapshots`),
  snapshot: (id: string, sid: number) => req<Workspace>("GET", `/api/workspaces/${id}/snapshots/${sid}`),
  createSnapshot: (id: string, label: string) => req<{ id: number }>("POST", `/api/workspaces/${id}/snapshots`, { label }),
  regenerateToken: (id: string) => req<{ webhookToken: string }>("POST", `/api/workspaces/${id}/regenerate-token`),
  brief: (id: string, format: "md" | "json", lockin: boolean) => req<any>("GET", `/api/workspaces/${id}/brief?format=${format === "json" ? "json" : "md"}&lockin=${lockin ? 1 : 0}`),
  redteam: (id: string, focus: string) => req<any>("POST", `/api/workspaces/${id}/redteam`, { focus }),
  extract: (id: string) => req<any>("POST", `/api/workspaces/${id}/extract-assumptions`),
};

export type { GovernedChange };

export function download(filename: string, content: string, type = "text/plain") {
  const blob = new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
