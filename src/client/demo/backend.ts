// The API routes of src/server/app.ts, answered in the browser for the static demo.
// Seeding, trigger sync and validation are the server's own modules; only storage is swapped
// (vite.config.ts maps the server's ./db to ./memoryDb in demo mode).
import { analyzeWorkspace } from "../../engine/analyze";
import { buildBriefJson, buildBriefMarkdown } from "../../engine/brief";
import { governedDiff } from "../../engine/governance";
import { blankWorkspace, demoWorkspace } from "../../engine/seed";
import { runStress } from "../../engine/stress";
import type { SignpostReading, Workspace } from "../../engine/types";
import { scoreStrategies } from "../../engine/valueshift";
import { BlankSetupBody, ClientEvent, ReadingsBody, validate } from "../../server/contracts";
import { ensureDemo } from "../../server/seedDemo";
import { syncTriggerEvents, triggerResets } from "../../server/sync";
import { appendEvent, createSnapshot, getSnapshot, getWorkspace, listEvents, listSnapshots, listWorkspaces, openDb, putWorkspace } from "./memoryDb";

const store = openDb();
const db = store as any; // the server modules are typed against SQLite
ensureDemo(db);

type Reply = { status: number; body: any };
const ok = (body: unknown, status = 200): Reply => ({ status, body });
const fail = (status: number, error: string, extra: object = {}): Reply => ({ status, body: { error, ...extra } });
const issues = (e: { issues: { path: PropertyKey[]; message: string }[] }) => e.issues.map((i) => `${i.path.map(String).join(".")}: ${i.message}`);
const nowIso = () => new Date().toISOString();
const hex = (bytes: number) => [...crypto.getRandomValues(new Uint8Array(bytes))].map((b) => b.toString(16).padStart(2, "0")).join("");

export function handle(method: string, url: string, body: any, actor: string): Reply {
  const { pathname, searchParams: query } = new URL(url, "http://demo.local");
  const [, , root, id, action, sub] = pathname.split("/");
  if (root === "health") return ok({ ok: true, llmConfigured: false, model: "" });
  if (!id) return method === "POST" ? create(body, actor) : ok(listWorkspaces(store));
  const ws = getWorkspace(store, id);
  if (!ws) return fail(404, "NOT_FOUND");
  switch (`${method} ${action ?? ""}`) {
    case "GET ":
      return ok(ws);
    case "PUT ":
      return save(ws, body, actor);
    case "GET events":
      return ok(listEvents(store, id, query.get("type")?.split(",")));
    case "POST events":
      return postEvent(ws, body, actor);
    case "POST readings":
      return addReadings(ws, body, actor);
    case "GET snapshots": {
      if (!sub) return ok(listSnapshots(store, id));
      const snap = getSnapshot(store, id, Number(sub));
      return snap ? ok(snap) : fail(404, "NOT_FOUND");
    }
    case "POST snapshots": {
      const snap = createSnapshot(store, ws, String(body?.label || `${ws.asOfPeriod} snapshot`).slice(0, 120));
      appendEvent(store, id, "snapshot.created", actor, snap);
      return ok(snap, 201);
    }
    case "GET brief": {
      const lockin = query.get("lockin") === "1";
      const events = listEvents(store, id);
      const analysis = analyzeWorkspace(ws, { lockInSimulation: lockin, triggerResets: triggerResets(events) });
      const stress = runStress(ws, { respectLockIns: lockin });
      const input = { ws, analysis, stress, scores: scoreStrategies(ws, stress, ws.valueWeights), events, generatedAt: nowIso() };
      return ok(query.get("format") === "json" ? buildBriefJson(input) : buildBriefMarkdown(input));
    }
    default:
      return fail(503, "NOT_IN_DEMO", { message: "Not available in the online demo. Run KAIROS locally to use this." });
  }
}

function create(body: any, actor: string): Reply {
  let ws: Workspace;
  if (body?.mode === "demo") {
    ws = demoWorkspace(`demo-${hex(3)}`);
    ws.webhookToken = hex(16);
  } else if (body?.mode === "blank") {
    const s = BlankSetupBody.safeParse(body.setup);
    if (!s.success) return fail(400, "INVALID_SETUP", { errors: issues(s.error) });
    ws = blankWorkspace(`ws-${hex(4)}`, s.data, hex(16));
  } else {
    const v = validate({ ...body?.workspace, id: `ws-${hex(4)}`, updatedAt: nowIso() });
    if (!v.ok) return fail(400, "INVALID_WORKSPACE", { errors: v.errors });
    ws = v.ws;
  }
  ws.updatedAt = nowIso();
  putWorkspace(store, ws);
  appendEvent(store, ws.id, "audit.change", actor, { rationale: `Workspace created (${body.mode})`, changes: [] });
  syncTriggerEvents(db, ws);
  return ok(ws, 201);
}

function save(prev: Workspace, body: any, actor: string): Reply {
  const v = validate({ ...body.workspace, id: prev.id, webhookToken: prev.webhookToken, updatedAt: nowIso() });
  if (!v.ok) return fail(400, "INVALID_WORKSPACE", { errors: v.errors });
  const changes = governedDiff(prev, v.ws);
  const rationale = typeof body.rationale === "string" ? body.rationale.trim() : "";
  if (changes.length && rationale.length < 5) return fail(409, "RATIONALE_REQUIRED", { changes });
  putWorkspace(store, v.ws);
  if (changes.length) {
    appendEvent(store, prev.id, "audit.change", actor, { rationale, changes });
    const sw = changes.find((c) => c.path === "pathways.primary");
    if (sw) appendEvent(store, prev.id, "pathway.switch", actor, { from: sw.before, to: sw.after, rationale });
  }
  return ok({ workspace: v.ws, fired: syncTriggerEvents(db, v.ws), auditedChanges: changes.length });
}

function addReadings(ws: Workspace, body: any, actor: string): Reply {
  const b = ReadingsBody.safeParse(body);
  if (!b.success) return fail(400, "INVALID_READINGS", { errors: issues(b.error) });
  const { readings, source } = b.data;
  const valid = new Set(ws.signposts.map((s) => s.id));
  const recordedAt = nowIso();
  const accepted: SignpostReading[] = readings.filter((r) => valid.has(r.signpostId)).map((r) => ({ ...r, source, recordedAt }));
  const rejected = readings.filter((r) => !valid.has(r.signpostId)).map((r) => ({ reading: r, reason: `unknown signpostId ${r.signpostId}` }));
  if (accepted.length) {
    ws.readings = [...ws.readings, ...accepted];
    ws.updatedAt = recordedAt;
    putWorkspace(store, ws);
    appendEvent(store, ws.id, "ingest.readings", actor, { source, count: accepted.length, periods: [...new Set(accepted.map((a) => a.period))] });
  }
  return ok({ accepted: accepted.length, rejected, fired: syncTriggerEvents(db, ws) });
}

function postEvent(ws: Workspace, body: any, actor: string): Reply {
  const p = ClientEvent.safeParse(body);
  if (!p.success) return fail(400, "INVALID_EVENT", { errors: issues(p.error) });
  const ev = p.data;
  const created = appendEvent(store, ws.id, ev.type, actor, ev.payload);
  if (ev.type === "trigger.reset")
    appendEvent(store, ws.id, "audit.change", actor, {
      rationale: ev.payload.rationale,
      changes: [{ path: `triggers.${ev.payload.ruleId}.reset`, label: "Trigger manually reset", before: "FIRED", after: `re-armed after ${ev.payload.resetAfterPeriod}` }],
    });
  return ok(created, 201);
}
