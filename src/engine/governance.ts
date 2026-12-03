// Human-in-the-loop governance: detects changes to governed fields (risk tolerance, value
// weights, trigger thresholds, pathway switches) that must carry a logged rationale.
import type { Workspace } from "./types";

export interface GovernedChange {
  path: string;
  entityId?: string;
  label: string;
  before: unknown;
  after: unknown;
}

const TRIGGER_FIELDS = ["operator", "threshold", "consecutivePeriods", "hysteresis", "contingencyBudget", "enabled", "owner", "transferStationId"] as const;

function eq(a: unknown, b: unknown) {
  return JSON.stringify(a) === JSON.stringify(b);
}

export function governedDiff(prev: Workspace, next: Workspace): GovernedChange[] {
  const out: GovernedChange[] = [];
  for (const k of Object.keys(next.floors) as (keyof Workspace["floors"])[]) {
    if (!eq(prev.floors?.[k], next.floors[k])) out.push({ path: `floors.${k}`, label: `Viability floor: ${k}`, before: prev.floors?.[k], after: next.floors[k] });
  }
  for (const k of Object.keys(next.valueWeights) as (keyof Workspace["valueWeights"])[]) {
    if (!eq(prev.valueWeights?.[k], next.valueWeights[k]))
      out.push({ path: `valueWeights.${k}`, label: `Value weight: ${k}`, before: prev.valueWeights?.[k], after: next.valueWeights[k] });
  }
  if (!eq(prev.costs?.minimumCashFloor, next.costs.minimumCashFloor))
    out.push({ path: "costs.minimumCashFloor", label: "Minimum cash floor (risk tolerance)", before: prev.costs?.minimumCashFloor, after: next.costs.minimumCashFloor });

  const prevT = new Map(prev.triggers.map((t) => [t.id, t]));
  const nextT = new Map(next.triggers.map((t) => [t.id, t]));
  for (const [id, t] of nextT) {
    const p = prevT.get(id);
    if (!p) {
      out.push({ path: `triggers.${id}`, entityId: id, label: `Trigger rule created: ${t.name}`, before: null, after: summarizeRule(t) });
      continue;
    }
    for (const f of TRIGGER_FIELDS) {
      if (!eq(p[f], t[f])) out.push({ path: `triggers.${id}.${f}`, entityId: id, label: `Trigger "${t.name}" ${f}`, before: p[f], after: t[f] });
    }
  }
  for (const [id, p] of prevT) {
    if (!nextT.has(id)) out.push({ path: `triggers.${id}`, entityId: id, label: `Trigger rule deleted: ${p.name}`, before: summarizeRule(p), after: null });
  }
  const prevPrimary = prev.pathways.find((p) => p.isPrimary)?.id ?? null;
  const nextPrimary = next.pathways.find((p) => p.isPrimary)?.id ?? null;
  if (prevPrimary !== nextPrimary)
    out.push({ path: "pathways.primary", label: "Active (primary) pathway switched", before: prevPrimary, after: nextPrimary });
  return out;
}

function summarizeRule(t: Workspace["triggers"][number]) {
  return `${t.signpostId} ${t.operator} ${t.threshold} for ${t.consecutivePeriods}p`;
}
