// Lock-in exposure scoring and station blocking. Pure and deterministic.
import type { LockIn, OptionReopeningAction, Workspace } from "./types";

export const LOCKIN_WEIGHTS = { liability: 0.3, leadTime: 0.25, dependency: 0.3, duration: 0.15 } as const;

export interface LockInScore {
  lockInId: string;
  /** Cost to exit now: min(early exit penalty, full remaining liability). */
  exitCost: number;
  remainingLiability: number;
  components: { liability: number; leadTime: number; dependency: number; duration: number };
  score: number;
  band: "LOW" | "MODERATE" | "HIGH";
  neutralized: boolean;
}

const clamp01 = (x: number) => (Number.isFinite(x) ? Math.min(1, Math.max(0, x)) : 1);

/**
 * Lock-In Exposure Score (0–100):
 *   L = clamp(exitCost / (10% of annual revenue))
 *   T = clamp(switchingLeadMonths / 12)
 *   D = revenueDependency (0..1)
 *   R = clamp(remainingMonths / 36)
 *   score = 100·(0.30L + 0.25T + 0.30D + 0.15R)
 * A completed option-reopening action that unblocks stations halves the score (neutralized).
 */
export function lockInScore(l: LockIn, annualRevenue: number, actions: OptionReopeningAction[] = []): LockInScore {
  const remainingLiability = l.monthlyCost * Math.max(0, l.remainingMonths);
  const exitCost = l.kind === "skill_concentration" ? 0 : Math.min(l.earlyExitPenalty, remainingLiability || l.earlyExitPenalty);
  const ref = annualRevenue > 0 ? annualRevenue * 0.1 : 0;
  const components = {
    liability: ref > 0 ? clamp01(exitCost / ref) : exitCost > 0 ? 1 : 0,
    leadTime: clamp01(l.switchingLeadMonths / 12),
    dependency: clamp01(l.revenueDependency),
    duration: clamp01(l.remainingMonths / 36),
  };
  const neutralized = actions.some((a) => a.lockInId === l.id && a.done && a.unblocksStations);
  let score =
    100 *
    (LOCKIN_WEIGHTS.liability * components.liability +
      LOCKIN_WEIGHTS.leadTime * components.leadTime +
      LOCKIN_WEIGHTS.dependency * components.dependency +
      LOCKIN_WEIGHTS.duration * components.duration);
  if (neutralized) score /= 2;
  const band = score >= 60 ? "HIGH" : score >= 30 ? "MODERATE" : "LOW";
  return { lockInId: l.id, exitCost, remainingLiability, components, score, band, neutralized };
}

export function annualRevenue(ws: Workspace): number {
  return ws.engines.reduce((s, e) => s + e.activeCustomers * e.revenuePerCustomerMonthly * 12, 0);
}

export interface StationBlock {
  stationId: string;
  blockedBy: string[];
}

/**
 * A lock-in blocks its listed stations while it is still active at the station's quarter
 * (remainingMonths > quarter·3) and no completed option-reopening action neutralizes it.
 */
export function blockedStations(ws: Workspace): StationBlock[] {
  const out: StationBlock[] = [];
  for (const s of ws.stations) {
    const by = ws.lockIns
      .filter((l) => l.blocksStationIds.includes(s.id))
      .filter((l) => l.remainingMonths > s.quarter * 3)
      .filter((l) => !ws.reopeningActions.some((a) => a.lockInId === l.id && a.done && a.unblocksStations))
      .map((l) => l.id);
    if (by.length) out.push({ stationId: s.id, blockedBy: by });
  }
  return out;
}
