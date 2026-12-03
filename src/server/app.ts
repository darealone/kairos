import express, { type Request, type Response, type NextFunction } from "express";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { z } from "zod";
import { analyzeWorkspace } from "../engine/analyze";
import { buildBriefJson, buildBriefMarkdown } from "../engine/brief";
import { governedDiff } from "../engine/governance";
import { integrityErrors, ReadingInput, WorkspaceSchema } from "../engine/schema";
import { blankWorkspace, demoWorkspace } from "../engine/seed";
import { runStress } from "../engine/stress";
import type { SignpostReading, Workspace } from "../engine/types";
import { scoreStrategies } from "../engine/valueshift";
import { appendEvent, createSnapshot, getSnapshot, getWorkspace, listEvents, listSnapshots, listWorkspaces, putWorkspace, type DB } from "./db";
import { extractAssumptions, llmConfigured, LlmNotConfigured, MODEL, runRedTeam } from "./llm";
import { syncTriggerEvents, triggerResets } from "./sync";

const actorOf = (req: Request) => String(req.header("x-dapp-actor") || "operator").slice(0, 80);
const nowIso = () => new Date().toISOString();

function validate(ws: unknown): { ok: true; ws: Workspace } | { ok: false; errors: string[] } {
  const r = WorkspaceSchema.safeParse(ws);
  if (!r.success) return { ok: false, errors: r.error.issues.slice(0, 30).map((i) => `${i.path.join(".")}: ${i.message}`) };
  const errs = integrityErrors(r.data);
  if (errs.length) return { ok: false, errors: errs };
  return { ok: true, ws: r.data as Workspace };
}

export function createApp(db: DB, opts: { serveStatic?: string } = {}) {
  const app = express();
  app.use(express.json({ limit: "10mb" }));

  const load = (req: Request, res: Response): Workspace | null => {
    const ws = getWorkspace(db, String(req.params.id));
    if (!ws) res.status(404).json({ error: "NOT_FOUND" });
    return ws;
  };

  app.get("/api/health", (_req, res) => res.json({ ok: true, llmConfigured: llmConfigured(), model: MODEL }));

  app.get("/api/workspaces", (_req, res) => res.json(listWorkspaces(db)));

  app.post("/api/workspaces", (req, res) => {
    const actor = actorOf(req);
    const mode = req.body?.mode;
    let ws: Workspace;
    if (mode === "demo") {
      ws = demoWorkspace(`demo-${crypto.randomBytes(3).toString("hex")}`);
      ws.webhookToken = crypto.randomBytes(16).toString("hex");
    } else if (mode === "blank") {
      const s = z
        .object({ name: z.string().min(1), industry: z.string(), currency: z.string().length(3), asOfPeriod: z.string().regex(/^\d{4}-\d{2}$/), cashOnHand: z.number(), corporateOverheadMonthly: z.number().min(0), minimumCashFloor: z.number(), engineName: z.string() })
        .safeParse(req.body.setup);
      if (!s.success) return res.status(400).json({ error: "INVALID_SETUP", errors: s.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`) });
      ws = blankWorkspace(`ws-${crypto.randomBytes(4).toString("hex")}`, s.data, crypto.randomBytes(16).toString("hex"));
    } else if (mode === "import") {
      const v = validate({ ...req.body.workspace, id: `ws-${crypto.randomBytes(4).toString("hex")}`, updatedAt: nowIso() });
      if (!v.ok) return res.status(400).json({ error: "INVALID_WORKSPACE", errors: v.errors });
      ws = v.ws;
    } else return res.status(400).json({ error: "mode must be demo | blank | import" });
    ws.updatedAt = nowIso();
    putWorkspace(db, ws);
    appendEvent(db, ws.id, "audit.change", actor, { rationale: `Workspace created (${mode})`, changes: [] });
    syncTriggerEvents(db, ws);
    res.status(201).json(ws);
  });

  app.get("/api/workspaces/:id", (req, res) => {
    const ws = load(req, res);
    if (ws) res.json(ws);
  });

  app.put("/api/workspaces/:id", (req, res) => {
    const prev = load(req, res);
    if (!prev) return;
    const actor = actorOf(req);
    const v = validate({ ...req.body.workspace, id: prev.id, webhookToken: prev.webhookToken, updatedAt: nowIso() });
    if (!v.ok) return res.status(400).json({ error: "INVALID_WORKSPACE", errors: v.errors });
    const changes = governedDiff(prev, v.ws);
    const rationale = typeof req.body.rationale === "string" ? req.body.rationale.trim() : "";
    if (changes.length && rationale.length < 5) return res.status(409).json({ error: "RATIONALE_REQUIRED", changes });
    putWorkspace(db, v.ws);
    if (changes.length) {
      appendEvent(db, v.ws.id, "audit.change", actor, { rationale, changes });
      const sw = changes.find((c) => c.path === "pathways.primary");
      if (sw) appendEvent(db, v.ws.id, "pathway.switch", actor, { from: sw.before, to: sw.after, rationale });
    }
    const fired = syncTriggerEvents(db, v.ws);
    res.json({ workspace: v.ws, fired, auditedChanges: changes.length });
  });

  app.post("/api/workspaces/:id/regenerate-token", (req, res) => {
    const ws = load(req, res);
    if (!ws) return;
    ws.webhookToken = crypto.randomBytes(16).toString("hex");
    ws.updatedAt = nowIso();
    putWorkspace(db, ws);
    appendEvent(db, ws.id, "audit.change", actorOf(req), { rationale: "Webhook token rotated", changes: [] });
    res.json({ webhookToken: ws.webhookToken });
  });

  // ---------------------------------------------------------------- Readings & webhook
  const addReadings = (ws: Workspace, inputs: z.infer<typeof ReadingInput>[], source: SignpostReading["source"], actor: string) => {
    const valid = new Set(ws.signposts.map((s) => s.id));
    const accepted: SignpostReading[] = [];
    const rejected: { reading: unknown; reason: string }[] = [];
    const recordedAt = nowIso();
    for (const r of inputs) {
      if (!valid.has(r.signpostId)) rejected.push({ reading: r, reason: `unknown signpostId ${r.signpostId}` });
      else accepted.push({ ...r, source, recordedAt });
    }
    if (accepted.length) {
      ws.readings = [...ws.readings, ...accepted];
      ws.updatedAt = recordedAt;
      putWorkspace(db, ws);
      appendEvent(db, ws.id, "ingest.readings", actor, { source, count: accepted.length, periods: [...new Set(accepted.map((a) => a.period))] });
    }
    const fired = syncTriggerEvents(db, ws);
    return { accepted: accepted.length, rejected, fired };
  };

  const ReadingsBody = z.object({ readings: z.array(ReadingInput).min(1).max(5000), source: z.enum(["manual", "csv"]).default("manual") });

  app.post("/api/workspaces/:id/readings", (req, res) => {
    const ws = load(req, res);
    if (!ws) return;
    const b = ReadingsBody.safeParse(req.body);
    if (!b.success) return res.status(400).json({ error: "INVALID_READINGS", errors: b.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`) });
    res.json(addReadings(ws, b.data.readings, b.data.source, actorOf(req)));
  });

  /** External tools (CRM, billing, n8n/Make) push readings here. Auth: x-dapp-token header. */
  app.post("/api/ingest/:id", (req, res) => {
    const ws = load(req, res);
    if (!ws) return;
    const token = String(req.header("x-dapp-token") || "");
    const a = Buffer.from(token);
    const b = Buffer.from(ws.webhookToken);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return res.status(401).json({ error: "INVALID_TOKEN" });
    const body = Array.isArray(req.body) ? { readings: req.body } : req.body?.readings ? req.body : { readings: [req.body] };
    const parsed = z.object({ readings: z.array(ReadingInput).min(1).max(5000) }).safeParse(body);
    if (!parsed.success) return res.status(400).json({ error: "INVALID_READINGS", errors: parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`) });
    res.json(addReadings(ws, parsed.data.readings, "webhook", `webhook:${String(req.header("x-dapp-source") || "external").slice(0, 40)}`));
  });

  // ---------------------------------------------------------------- Events (append-only)
  app.get("/api/workspaces/:id/events", (req, res) => {
    const ws = load(req, res);
    if (!ws) return;
    const types = typeof req.query.type === "string" ? req.query.type.split(",") : undefined;
    res.json(listEvents(db, ws.id, types));
  });

  const ClientEvent = z.discriminatedUnion("type", [
    z.object({ type: z.literal("dissent.signal"), payload: z.object({ summary: z.string().min(5), evidence: z.string(), linkedIds: z.array(z.string()), severity: z.number().int().min(1).max(5) }) }),
    z.object({ type: z.literal("dissent.resolution"), payload: z.object({ signalId: z.number().int(), status: z.enum(["ACTED", "DEFERRED", "DISMISSED"]), rationale: z.string().min(5) }) }),
    z.object({ type: z.literal("checklist.step"), payload: z.object({ fireEventId: z.number().int(), stepId: z.string(), done: z.boolean(), note: z.string().optional() }) }),
    z.object({ type: z.literal("trigger.reset"), payload: z.object({ ruleId: z.string(), resetAfterPeriod: z.string().regex(/^\d{4}-\d{2}$/), rationale: z.string().min(5) }) }),
  ]);

  app.post("/api/workspaces/:id/events", (req, res) => {
    const ws = load(req, res);
    if (!ws) return;
    const p = ClientEvent.safeParse(req.body);
    if (!p.success) return res.status(400).json({ error: "INVALID_EVENT", errors: p.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`) });
    const ev = p.data;
    if (ev.type === "dissent.signal") {
      const known = new Set([...ws.assumptions, ...ws.signposts, ...ws.triggers, ...ws.engines, ...ws.lockIns, ...ws.pathways].map((x) => x.id));
      const bad = ev.payload.linkedIds.filter((i) => !known.has(i));
      if (bad.length) return res.status(400).json({ error: "UNKNOWN_LINKED_IDS", errors: bad });
    }
    if (ev.type === "dissent.resolution" && !listEvents(db, ws.id, ["dissent.signal"]).some((e) => e.id === ev.payload.signalId))
      return res.status(400).json({ error: "UNKNOWN_SIGNAL" });
    if (ev.type === "checklist.step" && !listEvents(db, ws.id, ["trigger.fired"]).some((e) => e.id === ev.payload.fireEventId))
      return res.status(400).json({ error: "UNKNOWN_FIRE_EVENT" });
    if (ev.type === "trigger.reset" && !ws.triggers.some((t) => t.id === ev.payload.ruleId)) return res.status(400).json({ error: "UNKNOWN_RULE" });
    const created = appendEvent(db, ws.id, ev.type, actorOf(req), ev.payload);
    if (ev.type === "trigger.reset") appendEvent(db, ws.id, "audit.change", actorOf(req), { rationale: ev.payload.rationale, changes: [{ path: `triggers.${ev.payload.ruleId}.reset`, label: "Trigger manually reset", before: "FIRED", after: `re-armed after ${ev.payload.resetAfterPeriod}` }] });
    res.status(201).json(created);
  });

  // ---------------------------------------------------------------- Snapshots
  app.get("/api/workspaces/:id/snapshots", (req, res) => {
    const ws = load(req, res);
    if (ws) res.json(listSnapshots(db, ws.id));
  });
  app.post("/api/workspaces/:id/snapshots", (req, res) => {
    const ws = load(req, res);
    if (!ws) return;
    const label = String(req.body?.label || `${ws.asOfPeriod} snapshot`).slice(0, 120);
    const snap = createSnapshot(db, ws, label);
    appendEvent(db, ws.id, "snapshot.created", actorOf(req), snap);
    res.status(201).json(snap);
  });
  app.get("/api/workspaces/:id/snapshots/:sid", (req, res) => {
    const snap = getSnapshot(db, String(req.params.id), Number(req.params.sid));
    if (!snap) return res.status(404).json({ error: "NOT_FOUND" });
    res.json(snap);
  });

  // ---------------------------------------------------------------- Brief
  app.get("/api/workspaces/:id/brief", (req, res) => {
    const ws = load(req, res);
    if (!ws) return;
    const events = listEvents(db, ws.id);
    const analysis = analyzeWorkspace(ws, { lockInSimulation: req.query.lockin === "1", triggerResets: triggerResets(events) });
    const stress = req.query.stress === "0" ? null : runStress(ws, { respectLockIns: req.query.lockin === "1" });
    const scores = stress ? scoreStrategies(ws, stress, ws.valueWeights) : null;
    const input = { ws, analysis, stress, scores, events, generatedAt: nowIso() };
    if (req.query.format === "json") return res.json(buildBriefJson(input));
    res.type("text/markdown").send(buildBriefMarkdown(input));
  });

  // ---------------------------------------------------------------- LLM
  const llmError = (res: Response, e: unknown) => {
    if (e instanceof LlmNotConfigured) return res.status(503).json({ error: "LLM_NOT_CONFIGURED", message: e.message });
    res.status(502).json({ error: "LLM_ERROR", message: e instanceof Error ? e.message : String(e) });
  };

  app.post("/api/workspaces/:id/redteam", async (req, res) => {
    const ws = load(req, res);
    if (!ws) return;
    if (ws.engines.length === 0 || ws.engines.every((e) => e.topOfFunnel === 0)) return res.status(422).json({ error: "INSUFFICIENT_DATA", message: "Define at least one revenue engine with real inputs before red-teaming." });
    try {
      const analysis = analyzeWorkspace(ws, { lockInSimulation: true, triggerResets: triggerResets(listEvents(db, ws.id, ["trigger.reset"])) });
      const result = await runRedTeam(ws, analysis, typeof req.body?.focus === "string" ? req.body.focus.slice(0, 500) : undefined);
      const ev = appendEvent(db, ws.id, "ai.redteam", actorOf(req), result);
      res.json({ ...result, eventId: ev.id });
    } catch (e) {
      llmError(res, e);
    }
  });

  app.post("/api/workspaces/:id/extract-assumptions", async (req, res) => {
    const ws = load(req, res);
    if (!ws) return;
    if (ws.engines.length === 0) return res.status(422).json({ error: "INSUFFICIENT_DATA", message: "Define at least one revenue engine first." });
    try {
      const result = await extractAssumptions(ws, analyzeWorkspace(ws));
      const ev = appendEvent(db, ws.id, "ai.extraction", actorOf(req), result);
      res.json({ ...result, eventId: ev.id });
    } catch (e) {
      llmError(res, e);
    }
  });

  // ---------------------------------------------------------------- Static (production)
  if (opts.serveStatic && fs.existsSync(opts.serveStatic)) {
    app.use(express.static(opts.serveStatic));
    app.get(/^(?!\/api).*/, (_req, res) => res.sendFile(path.resolve(opts.serveStatic!, "index.html")));
  }

  app.use((err: any, _req: Request, res: Response, _next: NextFunction) => {
    if (err?.type === "entity.parse.failed") return res.status(400).json({ error: "INVALID_JSON" });
    console.error(err);
    res.status(500).json({ error: "INTERNAL", message: String(err?.message ?? err) });
  });
  return app;
}

export function ensureDemo(db: DB) {
  if (listWorkspaces(db).length === 0) {
    const ws = demoWorkspace();
    ws.updatedAt = nowIso();
    putWorkspace(db, ws);
    appendEvent(db, ws.id, "audit.change", "system", { rationale: "Demo workspace seeded", changes: [] });
    appendEvent(db, ws.id, "dissent.signal", "Analyst · Growth", {
      summary: "Organic demo bookings are holding only because SDRs are re-working old MQLs; fresh organic intent is falling faster than the dashboard shows.",
      evidence: "CRM source report Sep–Nov: share of demos from >90-day-old leads rose from 12% to 31%.",
      linkedIds: ["SP-CTD", "A-2", "SP-ARR"],
      severity: 4,
    });
    const s2 = appendEvent(db, ws.id, "dissent.signal", "CSM lead · Enterprise", {
      summary: "Three top-20 accounts asked about reducing seats at renewal after rolling out internal AI copilots.",
      evidence: "Renewal call notes (accounts redacted), Oct 2026.",
      linkedIds: ["A-4", "SP-USAGE", "E-ENT"],
      severity: 3,
    });
    appendEvent(db, ws.id, "dissent.resolution", "CRO", { signalId: s2.id, status: "DEFERRED", rationale: "Revisit after Q1 renewals; NRR still above plan." });
    syncTriggerEvents(db, ws);
  }
}
