// Deterministic unit economics, adaptation tipping points (ATP), lead-time / point of
// no return (PONR), and sensitivity. Pure functions only — no I/O, no randomness.
import type { DriverKey, LeadTimeConfig, RevenueEngine, SignpostReading, ViabilityFloors } from "./types";

export const DRIVERS: DriverKey[] = [
  "topOfFunnel",
  "conversionRate",
  "revenuePerCustomerMonthly",
  "grossMargin",
  "monthlyChurn",
  "acquisitionSpendMonthly",
  "fixedOverheadMonthly",
];

export const DRIVER_LABEL: Record<DriverKey, string> = {
  topOfFunnel: "Top-of-funnel volume",
  conversionRate: "Conversion rate",
  revenuePerCustomerMonthly: "Revenue / customer / mo",
  grossMargin: "Gross margin",
  monthlyChurn: "Monthly churn",
  acquisitionSpendMonthly: "Acquisition spend (CAC)",
  fixedOverheadMonthly: "Fixed overhead",
};

/** Direction in which a driver hurts the engine. */
export const ADVERSE: Record<DriverKey, "down" | "up"> = {
  topOfFunnel: "down",
  conversionRate: "down",
  revenuePerCustomerMonthly: "down",
  grossMargin: "down",
  monthlyChurn: "up",
  acquisitionSpendMonthly: "up",
  fixedOverheadMonthly: "up",
};

/** Upper bound on adverse multipliers for "up" drivers when searching for an ATP. */
export const MAX_UP_MULTIPLIER = 20;

export type RuleId = "payback" | "ltvToCac" | "contributionMargin";

export interface EngineMetrics {
  newCustomers: number;
  cac: number;
  monthlyGpPerCustomer: number;
  paybackMonths: number;
  expectedLifetimeMonths: number;
  ltv: number;
  ltvToCac: number;
  cohortRevenue: number;
  cohortGrossProfit: number;
  /** Value created by one month of operating the engine: cohort lifetime GP − spend − overhead. */
  cohortContribution: number;
  contributionMargin: number;
  currentMonthlyRevenue: number;
  currentMonthlyContribution: number;
}

export interface RuleCheck {
  rule: RuleId;
  label: string;
  value: number;
  limit: number;
  pass: boolean;
}

/** Expected customer lifetime in months, capped at horizon H: Σ_{t=0}^{H-1} (1-c)^t. */
export function expectedLifetimeMonths(churn: number, horizon: number): number {
  if (churn <= 0) return horizon;
  if (churn >= 1) return 1;
  return (1 - Math.pow(1 - churn, horizon)) / churn;
}

export function computeMetrics(e: RevenueEngine, floors: ViabilityFloors): EngineMetrics {
  const newCustomers = e.topOfFunnel * e.conversionRate;
  const gp = e.revenuePerCustomerMonthly * e.grossMargin;
  const cac = newCustomers > 0 ? e.acquisitionSpendMonthly / newCustomers : Infinity;
  const paybackMonths = gp > 0 ? cac / gp : Infinity;
  const life = expectedLifetimeMonths(e.monthlyChurn, floors.ltvHorizonMonths);
  const ltv = gp * life;
  const ltvToCac = cac === 0 ? Infinity : cac === Infinity ? 0 : ltv / cac;
  const cohortRevenue = newCustomers * e.revenuePerCustomerMonthly * life;
  const cohortGrossProfit = newCustomers * ltv;
  const cohortContribution = cohortGrossProfit - e.acquisitionSpendMonthly - e.fixedOverheadMonthly;
  const contributionMargin = cohortRevenue > 0 ? cohortContribution / cohortRevenue : -Infinity;
  const currentMonthlyRevenue = e.activeCustomers * e.revenuePerCustomerMonthly;
  const currentMonthlyContribution =
    currentMonthlyRevenue * e.grossMargin - e.acquisitionSpendMonthly - e.fixedOverheadMonthly;
  return {
    newCustomers,
    cac,
    monthlyGpPerCustomer: gp,
    paybackMonths,
    expectedLifetimeMonths: life,
    ltv,
    ltvToCac,
    cohortRevenue,
    cohortGrossProfit,
    cohortContribution,
    contributionMargin,
    currentMonthlyRevenue,
    currentMonthlyContribution,
  };
}

export function checkViability(m: EngineMetrics, floors: ViabilityFloors): RuleCheck[] {
  return [
    {
      rule: "payback",
      label: `CAC payback ≤ ${floors.maxPaybackMonths} mo`,
      value: m.paybackMonths,
      limit: floors.maxPaybackMonths,
      pass: m.paybackMonths <= floors.maxPaybackMonths,
    },
    {
      rule: "ltvToCac",
      label: `LTV:CAC ≥ ${floors.minLtvToCac}`,
      value: m.ltvToCac,
      limit: floors.minLtvToCac,
      pass: m.ltvToCac >= floors.minLtvToCac,
    },
    {
      rule: "contributionMargin",
      label: `Cohort contribution margin ≥ ${(floors.minContributionMargin * 100).toFixed(0)}%`,
      value: m.contributionMargin,
      limit: floors.minContributionMargin,
      pass: m.contributionMargin >= floors.minContributionMargin,
    },
  ];
}

export function isViable(e: RevenueEngine, floors: ViabilityFloors): boolean {
  return checkViability(computeMetrics(e, floors), floors).every((c) => c.pass);
}

export function withDriver(e: RevenueEngine, driver: DriverKey, value: number): RevenueEngine {
  return { ...e, [driver]: value };
}

function clampDriver(driver: DriverKey, v: number): number {
  if (driver === "monthlyChurn" || driver === "grossMargin" || driver === "conversionRate") {
    return Math.min(1, Math.max(0, v));
  }
  return Math.max(0, v);
}

export type AtpStatus = "OK" | "BREACHED" | "NO_TIPPING_POINT_IN_RANGE" | "INSUFFICIENT_DATA";

export interface TippingPoint {
  engineId: string;
  driver: DriverKey;
  status: AtpStatus;
  current: number;
  /** Driver value at which the engine stops being viable. */
  threshold: number | null;
  /** Signed relative change from current to threshold (e.g. -0.27 = a 27% drop). */
  changePct: number | null;
  /** Rule that fails first beyond the threshold. */
  bindingRule: RuleId | null;
}

/**
 * Adaptation Tipping Point for one driver: the driver value where the engine flips from
 * viable to non-viable, holding all other drivers constant. Solved by bisection on the
 * (monotone) viability predicate, accurate to ~1e-12 relative.
 */
export function tippingPoint(e: RevenueEngine, driver: DriverKey, floors: ViabilityFloors): TippingPoint {
  const current = e[driver];
  const base: TippingPoint = { engineId: e.id, driver, status: "OK", current, threshold: null, changePct: null, bindingRule: null };
  if (!Number.isFinite(current) || current < 0) return { ...base, status: "INSUFFICIENT_DATA" };
  const dir = ADVERSE[driver];
  const at = (mult: number) => withDriver(e, driver, clampDriver(driver, current * mult));
  const atValue = (v: number) => withDriver(e, driver, clampDriver(driver, v));

  if (!isViable(e, floors)) {
    return { ...base, status: "BREACHED", threshold: current, changePct: 0, bindingRule: firstFailing(e, floors) };
  }
  let lo: number; // viable value
  let hi: number; // non-viable value
  if (dir === "down") {
    if (isViable(atValue(0), floors)) return { ...base, status: "NO_TIPPING_POINT_IN_RANGE" };
    lo = current;
    hi = 0;
  } else {
    if (current === 0) {
      // Search absolute scale for zero-valued "up" drivers (e.g. zero churn).
      const probe = driver === "monthlyChurn" ? 1 : 1e9;
      if (isViable(atValue(probe), floors)) return { ...base, status: "NO_TIPPING_POINT_IN_RANGE" };
      lo = 0;
      hi = probe;
    } else {
      const maxV = clampDriver(driver, current * MAX_UP_MULTIPLIER);
      if (isViable(at(MAX_UP_MULTIPLIER), floors)) return { ...base, status: "NO_TIPPING_POINT_IN_RANGE" };
      lo = current;
      hi = maxV;
    }
  }
  for (let i = 0; i < 200; i++) {
    const mid = (lo + hi) / 2;
    if (mid === lo || mid === hi) break;
    if (isViable(atValue(mid), floors)) lo = mid;
    else hi = mid;
  }
  const threshold = lo;
  return {
    ...base,
    threshold,
    changePct: current === 0 ? null : threshold / current - 1,
    bindingRule: firstFailing(atValue(hi), floors),
  };
}

function firstFailing(e: RevenueEngine, floors: ViabilityFloors): RuleId | null {
  const fail = checkViability(computeMetrics(e, floors), floors).find((c) => !c.pass);
  return fail ? fail.rule : null;
}

export function allTippingPoints(e: RevenueEngine, floors: ViabilityFloors): TippingPoint[] {
  return DRIVERS.map((d) => tippingPoint(e, d, floors));
}

// ---------------------------------------------------------------- Lead time & PONR

/**
 * Months until a driver drifting adversely at a compounded monthly rate `drift`
 * (fraction of current value, positive = adverse) reaches `threshold`.
 * down drivers: v_t = v0·(1−d)^t   up drivers: v_t = v0·(1+d)^t
 */
export function monthsToThreshold(current: number, threshold: number, drift: number, dir: "down" | "up"): number {
  if (dir === "down" ? threshold >= current : threshold <= current) return 0;
  if (!(drift > 0)) return Infinity;
  if (dir === "down") {
    if (drift >= 1) return threshold > 0 ? 1 : Infinity;
    if (threshold <= 0) return Infinity;
    return Math.log(threshold / current) / Math.log(1 - drift);
  }
  return Math.log(threshold / current) / Math.log(1 + drift);
}

/**
 * Estimate compounded monthly growth from a reading series with log-linear least squares.
 * Returns null if fewer than 3 positive readings exist (INSUFFICIENT_DATA).
 */
export function estimateMonthlyGrowth(readings: SignpostReading[]): number | null {
  const pts = [...readings].filter((r) => r.value > 0).sort((a, b) => (a.period < b.period ? -1 : 1));
  if (pts.length < 3) return null;
  const n = pts.length;
  const xs = pts.map((_, i) => i);
  const ys = pts.map((p) => Math.log(p.value));
  const mx = xs.reduce((a, b) => a + b, 0) / n;
  const my = ys.reduce((a, b) => a + b, 0) / n;
  let num = 0;
  let den = 0;
  for (let i = 0; i < n; i++) {
    num += (xs[i] - mx) * (ys[i] - my);
    den += (xs[i] - mx) ** 2;
  }
  return Math.exp(num / den) - 1;
}

export type LeadStatus = "NOMINAL" | "LEAD_TIME_WARNING" | "PAST_PONR" | "BREACHED" | "NO_TIPPING_POINT" | "INSUFFICIENT_DATA";

export interface LeadTimeResult {
  configId: string;
  engineId: string;
  driver: DriverKey;
  atp: TippingPoint;
  drift: number | null;
  driftSource: "simulated" | "signpost";
  monthsToAtp: number | null;
  pointOfNoReturnMonths: number | null;
  buildLeadMonths: number;
  status: LeadStatus;
  /** Monthly projection for the runway-vs-lead-time curve. */
  curve: { month: number; driverValue: number; headroomPct: number }[];
}

export function leadTimeAnalysis(
  cfg: LeadTimeConfig,
  engine: RevenueEngine,
  floors: ViabilityFloors,
  readings: SignpostReading[],
  horizonMonths = 36,
): LeadTimeResult {
  const atp = tippingPoint(engine, cfg.driver, floors);
  const dir = ADVERSE[cfg.driver];
  let drift: number | null = cfg.simulatedMonthlyDrift;
  let driftSource: "simulated" | "signpost" = "simulated";
  if (cfg.driftSignpostId) {
    driftSource = "signpost";
    const g = estimateMonthlyGrowth(readings.filter((r) => r.signpostId === cfg.driftSignpostId));
    drift = g === null ? null : dir === "down" ? -g : g;
  }
  const base = { configId: cfg.id, engineId: engine.id, driver: cfg.driver, atp, drift, driftSource, buildLeadMonths: cfg.buildLeadMonths };
  const curve: LeadTimeResult["curve"] = [];
  if (drift !== null) {
    for (let t = 0; t <= horizonMonths; t++) {
      const v = clampDriver(cfg.driver, engine[cfg.driver] * Math.pow(dir === "down" ? 1 - drift : 1 + drift, t));
      const headroomPct = atp.threshold === null || atp.threshold === 0 && dir === "down" ? 1 : dir === "down" ? v / atp.threshold - 1 : atp.threshold / v - 1;
      curve.push({ month: t, driverValue: v, headroomPct });
    }
  }
  if (atp.status === "INSUFFICIENT_DATA" || drift === null) {
    return { ...base, monthsToAtp: null, pointOfNoReturnMonths: null, status: "INSUFFICIENT_DATA", curve };
  }
  if (atp.status === "BREACHED") {
    return { ...base, monthsToAtp: 0, pointOfNoReturnMonths: -cfg.buildLeadMonths, status: "BREACHED", curve };
  }
  if (atp.status === "NO_TIPPING_POINT_IN_RANGE" || atp.threshold === null) {
    return { ...base, monthsToAtp: null, pointOfNoReturnMonths: null, status: "NO_TIPPING_POINT", curve };
  }
  const monthsToAtp = monthsToThreshold(atp.current, atp.threshold, drift, dir);
  const ponr = monthsToAtp - cfg.buildLeadMonths;
  let status: LeadStatus;
  if (!Number.isFinite(monthsToAtp)) status = "NOMINAL";
  else if (ponr <= 0) status = "PAST_PONR";
  else if (ponr <= cfg.warningBufferMonths) status = "LEAD_TIME_WARNING";
  else status = "NOMINAL";
  return { ...base, monthsToAtp, pointOfNoReturnMonths: ponr, status, curve };
}

// ---------------------------------------------------------------- Sensitivity

export const SHOCKS = [0.1, 0.25, 0.5] as const;

export interface SensitivityRow {
  driver: DriverKey;
  atpChangePct: number | null;
  atpStatus: AtpStatus;
  cells: { shock: number; viable: boolean; cohortContribution: number; ltvToCac: number; paybackMonths: number }[];
}

/** Applies a 10/25/50% adverse move to each driver and ranks drivers by fragility. */
export function sensitivityMatrix(e: RevenueEngine, floors: ViabilityFloors): SensitivityRow[] {
  const rows = DRIVERS.map((driver) => {
    const tp = tippingPoint(e, driver, floors);
    const cells = SHOCKS.map((s) => {
      const mult = ADVERSE[driver] === "down" ? 1 - s : 1 + s;
      const shocked = withDriver(e, driver, clampDriver(driver, e[driver] * mult));
      const m = computeMetrics(shocked, floors);
      return {
        shock: s,
        viable: checkViability(m, floors).every((c) => c.pass),
        cohortContribution: m.cohortContribution,
        ltvToCac: m.ltvToCac,
        paybackMonths: m.paybackMonths,
      };
    });
    return { driver, atpChangePct: tp.changePct, atpStatus: tp.status, cells };
  });
  const key = (r: SensitivityRow) =>
    r.atpStatus === "BREACHED" ? -1 : r.atpChangePct === null ? Infinity : Math.abs(r.atpChangePct);
  return rows.sort((a, b) => key(a) - key(b));
}
