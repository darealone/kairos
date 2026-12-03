// Aggregates every deterministic computation for a workspace into one analysis object.
// This is what the UI renders, the brief exporter summarizes, and the red-team LLM receives.
import {
  allTippingPoints,
  checkViability,
  computeMetrics,
  estimateMonthlyGrowth,
  type EngineMetrics,
  type LeadTimeResult,
  type RuleCheck,
  type TippingPoint,
} from "./economics";
import { annualRevenue, lockInScore, type LockInScore } from "./lockin";
import { analyzePathways, computeLeadResults, type PathwayAnalysis } from "./pathways";
import { evaluateTrigger, normalizeSeries, type TriggerEvaluation } from "./triggers";
import type { Workspace } from "./types";

export interface EngineAnalysis {
  engineId: string;
  metrics: EngineMetrics;
  checks: RuleCheck[];
  viable: boolean;
  tippingPoints: TippingPoint[];
  /** Driver with the smallest adverse move to ATP. */
  mostFragile: TippingPoint | null;
}

export interface SignpostHealth {
  signpostId: string;
  latest: number | null;
  latestPeriod: string | null;
  monthlyTrend: number | null;
  readings: number;
  worstTriggerState: TriggerEvaluation["state"] | null;
}

export interface WorkspaceAnalysis {
  engines: EngineAnalysis[];
  leadTimes: LeadTimeResult[];
  triggers: TriggerEvaluation[];
  lockIns: LockInScore[];
  pathways: PathwayAnalysis;
  signposts: SignpostHealth[];
  annualRevenue: number;
  monthlyBurn: number;
  runwayMonths: number | null;
}

const STATE_RANK: Record<string, number> = { FIRED: 4, ARMED: 3, NOMINAL: 2, NO_DATA: 1, DISABLED: 0 };

export function analyzeWorkspace(ws: Workspace, opts: { lockInSimulation?: boolean; triggerResets?: Record<string, string> } = {}): WorkspaceAnalysis {
  const engines: EngineAnalysis[] = ws.engines.map((e) => {
    const metrics = computeMetrics(e, ws.floors);
    const checks = checkViability(metrics, ws.floors);
    const tps = allTippingPoints(e, ws.floors);
    const candidates = tps.filter((t) => t.status === "OK" || t.status === "BREACHED");
    const mostFragile =
      candidates.sort((a, b) => (a.status === "BREACHED" ? -1 : Math.abs(a.changePct ?? Infinity)) - (b.status === "BREACHED" ? -1 : Math.abs(b.changePct ?? Infinity)))[0] ??
      null;
    return { engineId: e.id, metrics, checks, viable: checks.every((c) => c.pass), tippingPoints: tps, mostFragile };
  });
  const leadTimes = computeLeadResults(ws);
  const triggers = ws.triggers.map((t) => evaluateTrigger(t, ws.readings, opts.triggerResets?.[t.id]));
  const rev = annualRevenue(ws);
  const lockIns = ws.lockIns.map((l) => lockInScore(l, rev, ws.reopeningActions));
  const pathways = analyzePathways(ws, opts.lockInSimulation ?? false, leadTimes);
  const signposts: SignpostHealth[] = ws.signposts.map((s) => {
    const series = normalizeSeries(ws.readings, s.id);
    const evals = triggers.filter((t) => ws.triggers.find((r) => r.id === t.ruleId)?.signpostId === s.id);
    const worst = evals.length ? evals.reduce((a, b) => (STATE_RANK[b.state] > STATE_RANK[a.state] ? b : a)).state : null;
    return {
      signpostId: s.id,
      latest: series.length ? series[series.length - 1].value : null,
      latestPeriod: series.length ? series[series.length - 1].period : null,
      monthlyTrend: estimateMonthlyGrowth(series),
      readings: series.length,
      worstTriggerState: worst,
    };
  });
  const engineContribution = engines.reduce((a, e) => a + e.metrics.currentMonthlyContribution, 0);
  const monthlyNet = engineContribution - ws.costs.corporateOverheadMonthly;
  const monthlyBurn = -monthlyNet;
  const runwayMonths = monthlyNet >= 0 ? null : (ws.costs.cashOnHand - ws.costs.minimumCashFloor) / monthlyBurn;
  return { engines, leadTimes, triggers, lockIns, pathways, signposts, annualRevenue: rev, monthlyBurn, runwayMonths };
}
