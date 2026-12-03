// Reconciles deterministic trigger evaluation with the immutable event ledger.
import { evaluateTrigger } from "../engine/triggers";
import type { LedgerEvent, Workspace } from "../engine/types";
import { appendEvent, listEvents, type DB } from "./db";

/** Latest human reset period per rule (from trigger.reset events). */
export function triggerResets(events: LedgerEvent[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const e of events) if (e.type === "trigger.reset") out[e.payload.ruleId] = e.payload.resetAfterPeriod;
  return out;
}

/**
 * For every rule currently FIRED, append exactly one immutable trigger.fired event per firing
 * (keyed by ruleId + firedAtPeriod + reset epoch). Returns newly created events.
 */
export function syncTriggerEvents(db: DB, ws: Workspace, actor = "system"): LedgerEvent[] {
  const events = listEvents(db, ws.id, ["trigger.fired", "trigger.reset"]);
  const resets = triggerResets(events);
  const created: LedgerEvent[] = [];
  for (const rule of ws.triggers) {
    const ev = evaluateTrigger(rule, ws.readings, resets[rule.id]);
    if (ev.state !== "FIRED" || !ev.firedAtPeriod) continue;
    const epoch = resets[rule.id] ?? null;
    const exists = events.some((e) => e.type === "trigger.fired" && e.payload.ruleId === rule.id && e.payload.firedAtPeriod === ev.firedAtPeriod && (e.payload.resetEpoch ?? null) === epoch);
    if (exists) continue;
    const station = ws.stations.find((s) => s.id === rule.transferStationId);
    created.push(
      appendEvent(db, ws.id, "trigger.fired", actor, {
        ruleId: rule.id,
        ruleName: rule.name,
        signpostId: rule.signpostId,
        condition: `${rule.signpostId} ${rule.operator} ${rule.threshold} for ${rule.consecutivePeriods} consecutive periods (hysteresis ${rule.hysteresis})`,
        firedAtPeriod: ev.firedAtPeriod,
        resetEpoch: epoch,
        evidence: ev.history.slice(-Math.max(rule.consecutivePeriods + 2, 4)),
        contingencyBudget: rule.contingencyBudget,
        transferStationId: rule.transferStationId ?? null,
        transferTo: station ? ws.pathways.find((p) => p.id === station.toPathwayId)?.name ?? null : null,
        owner: rule.owner,
        checklist: rule.checklist,
      }),
    );
  }
  return created;
}
