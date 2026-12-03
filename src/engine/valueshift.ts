// Multi-objective value-shift scoring. Leadership owns the weights; math is deterministic.
import type { StressResult } from "./stress";
import type { ValueWeights, Workspace } from "./types";

export const OBJECTIVES: { key: keyof ValueWeights; label: string }[] = [
  { key: "shortTermEbitda", label: "Short-term EBITDA" },
  { key: "survivability", label: "Survivability" },
  { key: "customerTrust", label: "Customer trust" },
  { key: "cashPreservation", label: "Cash preservation" },
];

export interface ScoredStrategy {
  strategyId: string;
  label: string;
  raw: Record<keyof ValueWeights, number>;
  normalized: Record<keyof ValueWeights, number>;
  score: number;
  rank: number;
}

/**
 * raw objectives per strategy:
 *   shortTermEbitda  = mean year-1 EBITDA
 *   survivability    = P(cash never breaches floor)
 *   customerTrust    = leadership trust score (0–10) of the strategy's final pathway
 *   cashPreservation = median cash trough / starting cash
 * Each objective is min–max normalized across strategies (all-equal → 1).
 * score = Σ wᵢ·normᵢ / Σ wᵢ ; ties broken by strategy id for stable ranking.
 */
export function scoreStrategies(ws: Workspace, stress: StressResult, weights: ValueWeights): ScoredStrategy[] {
  const rows = stress.strategies.map((s) => ({
    strategyId: s.strategyId,
    label: s.label,
    raw: {
      shortTermEbitda: s.meanYear1Ebitda,
      survivability: s.survivalProbability,
      customerTrust: ws.pathways.find((p) => p.id === s.finalPathwayId)?.trustScore ?? 0,
      cashPreservation: ws.costs.cashOnHand > 0 ? s.cashTrough.p50 / ws.costs.cashOnHand : 0,
    },
  }));
  const keys = OBJECTIVES.map((o) => o.key);
  const norm: Record<string, Record<keyof ValueWeights, number>> = {};
  for (const r of rows) norm[r.strategyId] = { shortTermEbitda: 0, survivability: 0, customerTrust: 0, cashPreservation: 0 };
  for (const k of keys) {
    const vals = rows.map((r) => r.raw[k]);
    const lo = Math.min(...vals);
    const hi = Math.max(...vals);
    for (const r of rows) norm[r.strategyId][k] = hi - lo < 1e-12 ? 1 : (r.raw[k] - lo) / (hi - lo);
  }
  const wsum = keys.reduce((a, k) => a + Math.max(0, weights[k]), 0);
  const scored = rows.map((r) => ({
    ...r,
    normalized: norm[r.strategyId],
    score: wsum > 0 ? keys.reduce((a, k) => a + Math.max(0, weights[k]) * norm[r.strategyId][k], 0) / wsum : 0,
    rank: 0,
  }));
  scored.sort((a, b) => b.score - a.score || a.strategyId.localeCompare(b.strategyId));
  scored.forEach((s, i) => (s.rank = i + 1));
  return scored;
}
