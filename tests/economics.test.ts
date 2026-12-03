import { describe, expect, it } from "vitest";
import {
  computeMetrics,
  estimateMonthlyGrowth,
  expectedLifetimeMonths,
  isViable,
  leadTimeAnalysis,
  monthsToThreshold,
  sensitivityMatrix,
  tippingPoint,
  withDriver,
} from "../src/engine/economics";
import type { LeadTimeConfig, RevenueEngine, SignpostReading, ViabilityFloors } from "../src/engine/types";

const floors: ViabilityFloors = { maxPaybackMonths: 12, minLtvToCac: 3, minContributionMargin: 0, ltvHorizonMonths: 36 };

// Hand-checkable engine: 100 new customers/mo, $100 GP/customer/mo, churn 0 → lifetime 36.
const engine: RevenueEngine = {
  id: "E",
  name: "Test",
  model: "subscription",
  topOfFunnel: 10000,
  conversionRate: 0.01,
  revenuePerCustomerMonthly: 200,
  grossMargin: 0.5,
  monthlyChurn: 0,
  acquisitionSpendMonthly: 60000, // CAC 600 → payback 6, LTV 3600, LTV:CAC 6
  fixedOverheadMonthly: 0,
  activeCustomers: 1000,
  nrr: 1,
};

describe("unit economics", () => {
  it("computes CAC, payback, LTV and LTV:CAC exactly", () => {
    const m = computeMetrics(engine, floors);
    expect(m.newCustomers).toBeCloseTo(100, 10);
    expect(m.cac).toBeCloseTo(600, 10);
    expect(m.monthlyGpPerCustomer).toBe(100);
    expect(m.paybackMonths).toBeCloseTo(6, 10);
    expect(m.expectedLifetimeMonths).toBe(36);
    expect(m.ltv).toBeCloseTo(3600, 10);
    expect(m.ltvToCac).toBeCloseTo(6, 10);
    expect(m.cohortContribution).toBeCloseTo(100 * 3600 - 60000, 6);
    expect(m.currentMonthlyContribution).toBeCloseTo(1000 * 200 * 0.5 - 60000, 6);
  });

  it("expected lifetime is a capped geometric series", () => {
    expect(expectedLifetimeMonths(0, 36)).toBe(36);
    expect(expectedLifetimeMonths(1, 36)).toBe(1);
    // Σ_{t=0}^{2} 0.9^t = 1 + 0.9 + 0.81
    expect(expectedLifetimeMonths(0.1, 3)).toBeCloseTo(2.71, 10);
  });

  it("zero conversions → infinite CAC, non-viable", () => {
    const m = computeMetrics(withDriver(engine, "conversionRate", 0), floors);
    expect(m.cac).toBe(Infinity);
    expect(m.paybackMonths).toBe(Infinity);
    expect(m.ltvToCac).toBe(0);
    expect(isViable(withDriver(engine, "conversionRate", 0), floors)).toBe(false);
  });
});

describe("adaptation tipping points", () => {
  it("conversion ATP matches the analytic LTV:CAC floor (−50%)", () => {
    // LTV:CAC = 3600 / (60000/n) ≥ 3 → n ≥ 50 → conversion ≥ 0.005 (payback floor binds at n=50 too: 600·2/100=12).
    const tp = tippingPoint(engine, "conversionRate", floors);
    expect(tp.status).toBe("OK");
    expect(tp.threshold!).toBeCloseTo(0.005, 9);
    expect(tp.changePct!).toBeCloseTo(-0.5, 7);
    expect(isViable(withDriver(engine, "conversionRate", tp.threshold!), floors)).toBe(true);
    expect(isViable(withDriver(engine, "conversionRate", tp.threshold! * 0.999), floors)).toBe(false);
  });

  it("spend ATP: CAC doubles (+100%)", () => {
    const tp = tippingPoint(engine, "acquisitionSpendMonthly", floors);
    expect(tp.threshold!).toBeCloseTo(120000, 3);
    expect(tp.changePct!).toBeCloseTo(1, 6);
  });

  it("churn ATP solves the geometric lifetime equation", () => {
    // Need lifetime L(c) = 18 (LTV 1800 = 3 × CAC 600). Verify by plugging back in.
    const tp = tippingPoint(engine, "monthlyChurn", floors);
    expect(tp.status).toBe("OK");
    expect(expectedLifetimeMonths(tp.threshold!, 36)).toBeCloseTo(18, 6);
    expect(tp.bindingRule).toBe("ltvToCac");
  });

  it("reports BREACHED when already non-viable", () => {
    const broken = withDriver(engine, "acquisitionSpendMonthly", 200000);
    const tp = tippingPoint(broken, "conversionRate", floors);
    expect(tp.status).toBe("BREACHED");
    expect(tp.changePct).toBe(0);
  });

  it("reports NO_TIPPING_POINT_IN_RANGE for drivers that cannot break the engine", () => {
    // Overhead does not enter payback or LTV:CAC; with a −∞ allowed margin floor it never binds.
    const tp = tippingPoint(engine, "fixedOverheadMonthly", { ...floors, minContributionMargin: -Infinity });
    expect(tp.status).toBe("NO_TIPPING_POINT_IN_RANGE");
  });

  it("flags INSUFFICIENT_DATA for invalid inputs", () => {
    expect(tippingPoint(withDriver(engine, "topOfFunnel", NaN), "topOfFunnel", floors).status).toBe("INSUFFICIENT_DATA");
  });
});

describe("lead time & point of no return", () => {
  it("monthsToThreshold uses compounded decay", () => {
    // 100 → 50 at 10%/mo decay: ln(0.5)/ln(0.9)
    expect(monthsToThreshold(100, 50, 0.1, "down")).toBeCloseTo(Math.log(0.5) / Math.log(0.9), 10);
    expect(monthsToThreshold(100, 200, 0.1, "up")).toBeCloseTo(Math.log(2) / Math.log(1.1), 10);
    expect(monthsToThreshold(100, 50, 0, "down")).toBe(Infinity);
    expect(monthsToThreshold(100, 120, 0.1, "down")).toBe(0); // already past
  });

  it("estimates drift from readings by log-linear regression", () => {
    const rs: SignpostReading[] = [0, 1, 2, 3, 4].map((i) => ({ signpostId: "S", period: `2026-0${i + 1}`, value: 100 * Math.pow(0.95, i), source: "seed", recordedAt: "" }));
    expect(estimateMonthlyGrowth(rs)!).toBeCloseTo(-0.05, 10);
    expect(estimateMonthlyGrowth(rs.slice(0, 2))).toBeNull();
  });

  const cfg: LeadTimeConfig = { id: "LT", engineId: "E", driver: "conversionRate", alternativeName: "Alt", buildLeadMonths: 6, simulatedMonthlyDrift: 0.05, warningBufferMonths: 3 };

  it("PONR = months to ATP − build lead time", () => {
    const r = leadTimeAnalysis(cfg, engine, floors, []);
    const expected = Math.log(0.5) / Math.log(0.95); // ≈ 13.51
    expect(r.monthsToAtp!).toBeCloseTo(expected, 6);
    expect(r.pointOfNoReturnMonths!).toBeCloseTo(expected - 6, 6);
    expect(r.status).toBe("NOMINAL");
  });

  it("classifies warning / past-PONR / insufficient data", () => {
    expect(leadTimeAnalysis({ ...cfg, buildLeadMonths: 12 }, engine, floors, []).status).toBe("LEAD_TIME_WARNING");
    expect(leadTimeAnalysis({ ...cfg, buildLeadMonths: 14 }, engine, floors, []).status).toBe("PAST_PONR");
    expect(leadTimeAnalysis({ ...cfg, driftSignpostId: "missing" }, engine, floors, []).status).toBe("INSUFFICIENT_DATA");
  });

  it("curve crosses zero headroom at the ATP month", () => {
    const r = leadTimeAnalysis(cfg, engine, floors, [], 24);
    const m13 = r.curve[13].headroomPct;
    const m14 = r.curve[14].headroomPct;
    expect(m13).toBeGreaterThan(0);
    expect(m14).toBeLessThan(0);
  });
});

describe("sensitivity matrix", () => {
  it("ranks the driver that breaks fastest first and flags non-viable shocks", () => {
    const rows = sensitivityMatrix(engine, floors);
    expect(Math.abs(rows[0].atpChangePct!)).toBeLessThanOrEqual(Math.abs(rows[1].atpChangePct ?? Infinity));
    const conv = rows.find((r) => r.driver === "conversionRate")!;
    expect(conv.cells.map((c) => c.viable)).toEqual([true, true, true]); // −50% is exactly the ATP (still viable)
    const gm = rows.find((r) => r.driver === "grossMargin")!;
    expect(gm.cells[2].viable).toBe(true);
  });
});
