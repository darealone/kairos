// Explainer story model: one decision traced through objective → signal → scenario → consequence → action.
// Pure and deterministic. Every number the explainer shows comes from here, computed by the same engine
// functions the cockpit uses. Scenario changes (drift multiplier, reskilling done, lock-in simulation)
// are applied to a cloned workspace, so the live data is never touched.
import { estimateMonthlyGrowth, ADVERSE, DRIVER_LABEL, type LeadTimeResult } from "./economics";
import { analyzePathways, computeLeadResults, type StationStatus } from "./pathways";
import { evaluateTrigger, normalizeSeries, type TriggerEvaluation } from "./triggers";
import type { Assumption, LeadTimeConfig, LockIn, OptionReopeningAction, Pathway, RevenueEngine, Signpost, TransferStation, TriggerRule, Workspace } from "./types";

export interface StoryScenario {
  /** Multiplier on the observed signpost drift: 0.5 slower, 1 observed, 1.5 faster. */
  driftFactor: number;
  /** Treat the option-reopening actions for blocking lock-ins as done. */
  reopened: boolean;
  /** Apply lock-in blocking (the cockpit's lock-in simulation). */
  lockInSimulation: boolean;
}

export const DEFAULT_SCENARIO: StoryScenario = { driftFactor: 1, reopened: false, lockInSimulation: true };

export type VerdictKind = "EXECUTE" | "DEAD_END" | "TOO_LATE" | "START_NOW" | "PREPARE" | "WATCH";

export interface Story {
  ok: true;
  trigger: TriggerRule;
  triggerEval: TriggerEvaluation;
  signpost: Signpost;
  engine: RevenueEngine;
  assumption: Assumption | null;
  leadCfg: LeadTimeConfig;
  driverLabel: string;
  from: Pathway;
  to: Pathway;
  station: TransferStation;
  /** Drift estimated from the signpost readings (fraction per month, positive = adverse). */
  observedDrift: number;
  /** Drift used in this scenario. */
  drift: number;
  lead: LeadTimeResult;
  tippingQuarter: number | null;
  stationStatus: StationStatus;
  completeQuarter: number;
  blockingLockIns: LockIn[];
  /** Reopening actions that would unblock the station (open ones, or all when reopened). */
  reopeningActions: OptionReopeningAction[];
  horizonQuarters: number;
  /** Structured verdict; the client words it in the active language. */
  verdict: { kind: VerdictKind; tone: "nominal" | "warn" | "breach" };
}

export type StoryResult = Story | { ok: false; missing: string[] };

/** Pick the trigger to tell the story around: FIRED first, then ARMED, then any with an exit. */
export function pickStoryTrigger(ws: Workspace): TriggerRule | null {
  const candidates = ws.triggers.filter((t) => t.enabled && t.transferStationId && ws.stations.some((s) => s.id === t.transferStationId));
  if (!candidates.length) return null;
  const rank = (t: TriggerRule) => {
    const st = evaluateTrigger(t, ws.readings).state;
    return st === "FIRED" ? 0 : st === "ARMED" ? 1 : 2;
  };
  return [...candidates].sort((a, b) => rank(a) - rank(b))[0];
}

export function buildStory(ws: Workspace, scenario: StoryScenario = DEFAULT_SCENARIO, triggerId?: string): StoryResult {
  const missing: string[] = [];
  const trigger = triggerId ? ws.triggers.find((t) => t.id === triggerId) ?? null : pickStoryTrigger(ws);
  if (!trigger) return { ok: false, missing: ["an enabled trigger rule linked to a transfer station"] };
  const station = ws.stations.find((s) => s.id === trigger.transferStationId);
  const signpost = ws.signposts.find((s) => s.id === trigger.signpostId);
  const from = station && ws.pathways.find((p) => p.id === station.fromPathwayId);
  const to = station && ws.pathways.find((p) => p.id === station.toPathwayId);
  const leadCfg = from?.tippingFromLeadTimeId ? ws.leadTimes.find((l) => l.id === from.tippingFromLeadTimeId) : undefined;
  const engine = leadCfg && ws.engines.find((e) => e.id === leadCfg.engineId);
  if (!station) missing.push(`transfer station ${trigger.transferStationId}`);
  if (!signpost) missing.push(`signpost ${trigger.signpostId}`);
  if (!from || !to) missing.push("the station's from/to pathways");
  if (!leadCfg) missing.push(`a lead-time scenario linked to pathway ${from?.id ?? "?"}`);
  if (!engine) missing.push("the engine behind that lead-time scenario");
  if (!station || !signpost || !from || !to || !leadCfg || !engine) return { ok: false, missing };

  // Observed drift: from the lead-time config's signpost if set, else the trigger's signpost.
  const driftSp = leadCfg.driftSignpostId ?? trigger.signpostId;
  const g = estimateMonthlyGrowth(ws.readings.filter((r) => r.signpostId === driftSp));
  if (g === null) return { ok: false, missing: [`at least 3 readings for ${driftSp}`] };
  const observedDrift = ADVERSE[leadCfg.driver] === "down" ? -g : g;
  const drift = Math.max(0, observedDrift * scenario.driftFactor);

  // Scenario workspace: fixed drift on this lead-time config, optionally reopened lock-ins.
  const blockingIds = ws.lockIns.filter((l) => l.blocksStationIds.includes(station.id)).map((l) => l.id);
  const sim: Workspace = {
    ...ws,
    leadTimes: ws.leadTimes.map((l) => (l.id === leadCfg.id ? { ...l, driftSignpostId: undefined, simulatedMonthlyDrift: drift } : l)),
    reopeningActions: scenario.reopened ? ws.reopeningActions.map((a) => (blockingIds.includes(a.lockInId) && a.unblocksStations ? { ...a, done: true } : a)) : ws.reopeningActions,
  };
  const leadResults = computeLeadResults(sim);
  const lead = leadResults.find((r) => r.configId === leadCfg.id)!;
  const pa = analyzePathways(sim, scenario.lockInSimulation, leadResults);
  const st = pa.stations[station.id];
  const tippingQuarter = pa.tippingQuarter[from.id] ?? null;
  const blockingLockIns = st.blockedBy.map((id) => ws.lockIns.find((l) => l.id === id)!).filter(Boolean);
  const reopeningActions = ws.reopeningActions.filter((a) => blockingIds.includes(a.lockInId) && a.unblocksStations && (scenario.reopened || !a.done));
  const triggerEval = evaluateTrigger(trigger, ws.readings);
  const assumption =
    ws.assumptions.find((a) => a.linkedDriver === leadCfg.driver && a.linkedEngineIds.includes(engine.id) && a.linkedSignpostIds.includes(signpost.id)) ??
    ws.assumptions.find((a) => a.linkedDriver === leadCfg.driver && a.linkedEngineIds.includes(engine.id)) ??
    ws.assumptions.find((a) => a.linkedSignpostIds.includes(signpost.id)) ??
    null;

  const atp = lead.monthsToAtp;
  let verdict: Story["verdict"];
  if (st.status === "BLOCKED") verdict = { kind: "DEAD_END", tone: "breach" };
  else if (st.status === "TOO_LATE" || lead.status === "PAST_PONR" || lead.status === "BREACHED") verdict = { kind: "TOO_LATE", tone: "breach" };
  else if (triggerEval.state === "FIRED") verdict = { kind: "EXECUTE", tone: "warn" };
  else if (lead.status === "LEAD_TIME_WARNING") verdict = { kind: "START_NOW", tone: "warn" };
  else if (atp !== null && Number.isFinite(atp)) verdict = { kind: "PREPARE", tone: "nominal" };
  else verdict = { kind: "WATCH", tone: "nominal" };

  return {
    ok: true,
    trigger,
    triggerEval,
    signpost,
    engine,
    assumption,
    leadCfg,
    driverLabel: DRIVER_LABEL[leadCfg.driver],
    from,
    to,
    station,
    observedDrift,
    drift,
    lead,
    tippingQuarter,
    stationStatus: st.status,
    completeQuarter: st.completeQuarter,
    blockingLockIns,
    reopeningActions,
    horizonQuarters: ws.horizonQuarters,
    verdict,
  };
}

/** Trigger history series for the signal chapter (one reading per period, latest wins). */
export function storySeries(ws: Workspace, signpostId: string) {
  return normalizeSeries(ws.readings, signpostId);
}
