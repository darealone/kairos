// Deterministic pre-committed trigger engine with consecutive-period logic and hysteresis.
import type { ComparisonOp, SignpostReading, TriggerRule } from "./types";

export type TriggerState = "NOMINAL" | "ARMED" | "FIRED" | "DISABLED" | "NO_DATA";

export interface TriggerStep {
  period: string;
  value: number;
  breach: boolean;
  /** true when the reading cleared the threshold by at least the hysteresis band */
  cleared: boolean;
  streak: number;
  state: TriggerState;
}

export interface TriggerEvaluation {
  ruleId: string;
  state: TriggerState;
  streak: number;
  firedAtPeriod: string | null;
  lastValue: number | null;
  lastPeriod: string | null;
  history: TriggerStep[];
}

export function compare(value: number, op: ComparisonOp, threshold: number): boolean {
  switch (op) {
    case "<":
      return value < threshold;
    case "<=":
      return value <= threshold;
    case ">":
      return value > threshold;
    case ">=":
      return value >= threshold;
  }
}

/** Distance from the threshold on the safe side (positive = safe). */
function safeDistance(value: number, op: ComparisonOp, threshold: number): number {
  return op === "<" || op === "<=" ? value - threshold : threshold - value;
}

/** One reading per period: the most recently recorded wins. Sorted ascending by period. */
export function normalizeSeries(readings: SignpostReading[], signpostId: string): SignpostReading[] {
  const byPeriod = new Map<string, SignpostReading>();
  for (const r of readings) {
    if (r.signpostId !== signpostId || !Number.isFinite(r.value)) continue;
    const prev = byPeriod.get(r.period);
    if (!prev || prev.recordedAt <= r.recordedAt) byPeriod.set(r.period, r);
  }
  return [...byPeriod.values()].sort((a, b) => (a.period < b.period ? -1 : a.period > b.period ? 1 : 0));
}

/**
 * State machine per period:
 *  - FIRED is latched (immutable) until a human reset; readings at or before `resetAfterPeriod` are ignored.
 *  - breach → streak+1; FIRED when streak ≥ consecutivePeriods, else ARMED.
 *  - cleared (safe side by ≥ hysteresis) → streak 0, NOMINAL.
 *  - dead band (not breached, not cleared) → streak and state held. This prevents flapping
 *    when a signpost oscillates around its threshold.
 */
export function evaluateTrigger(rule: TriggerRule, readings: SignpostReading[], resetAfterPeriod?: string | null): TriggerEvaluation {
  const series = normalizeSeries(readings, rule.signpostId).filter((r) => !resetAfterPeriod || r.period > resetAfterPeriod);
  const out: TriggerEvaluation = {
    ruleId: rule.id,
    state: "NOMINAL",
    streak: 0,
    firedAtPeriod: null,
    lastValue: series.length ? series[series.length - 1].value : null,
    lastPeriod: series.length ? series[series.length - 1].period : null,
    history: [],
  };
  if (!rule.enabled) return { ...out, state: "DISABLED" };
  if (series.length === 0) return { ...out, state: "NO_DATA" };
  const n = Math.max(1, Math.floor(rule.consecutivePeriods));
  const band = Math.max(0, rule.hysteresis);
  let state: TriggerState = "NOMINAL";
  let streak = 0;
  for (const r of series) {
    const breach = compare(r.value, rule.operator, rule.threshold);
    const cleared = !breach && safeDistance(r.value, rule.operator, rule.threshold) >= band;
    if (state !== "FIRED") {
      if (breach) {
        streak += 1;
        if (streak >= n) {
          state = "FIRED";
          out.firedAtPeriod = r.period;
        } else state = "ARMED";
      } else if (cleared) {
        streak = 0;
        state = "NOMINAL";
      }
    }
    out.history.push({ period: r.period, value: r.value, breach, cleared, streak, state });
  }
  out.state = state;
  out.streak = streak;
  return out;
}
