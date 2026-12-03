import { describe, expect, it } from "vitest";
import { demoWorkspace } from "../src/engine/seed";
import { buildStrategies, cholesky, inverseTriangular, mulberry32, normCdf, quantile, runStress } from "../src/engine/stress";
import { scoreStrategies } from "../src/engine/valueshift";

describe("seeded RNG & distributions", () => {
  it("mulberry32 is reproducible and in [0,1)", () => {
    const a = mulberry32(42);
    const b = mulberry32(42);
    const xs = Array.from({ length: 1000 }, () => a());
    expect(xs).toEqual(Array.from({ length: 1000 }, () => b()));
    expect(xs.every((x) => x >= 0 && x < 1)).toBe(true);
    const mean = xs.reduce((s, x) => s + x, 0) / xs.length;
    expect(mean).toBeGreaterThan(0.45);
    expect(mean).toBeLessThan(0.55);
  });

  it("normCdf is accurate", () => {
    expect(normCdf(0)).toBeCloseTo(0.5, 6);
    expect(normCdf(1.959964)).toBeCloseTo(0.975, 5);
    expect(normCdf(-1)).toBeCloseTo(0.158655, 5);
  });

  it("inverse triangular hits min/mode/max", () => {
    expect(inverseTriangular(0, -1, 0, 1)).toBeCloseTo(-1);
    expect(inverseTriangular(0.5, -1, 0, 1)).toBeCloseTo(0);
    expect(inverseTriangular(1, -1, 0, 1)).toBeCloseTo(1);
  });

  it("cholesky reconstructs a PD matrix and repairs a non-PD one", () => {
    const m = [
      [1, 0.6],
      [0.6, 1],
    ];
    const { L, shrink } = cholesky(m);
    expect(shrink).toBe(1);
    expect(L[1][0] * L[1][0] + L[1][1] * L[1][1]).toBeCloseTo(1, 10);
    expect(L[1][0] * L[0][0]).toBeCloseTo(0.6, 10);
    const bad = [
      [1, 0.95, -0.95],
      [0.95, 1, 0.95],
      [-0.95, 0.95, 1],
    ];
    expect(cholesky(bad).shrink).toBeLessThan(1);
  });

  it("quantile interpolates", () => {
    expect(quantile([0, 10], 0.5)).toBe(5);
    expect(quantile([1, 2, 3, 4, 5], 0.25)).toBe(2);
  });
});

describe("Monte Carlo determinism (board-audit reproducibility)", () => {
  const ws = demoWorkspace();

  it("same seed → identical aggregated results", () => {
    const a = runStress(ws, { simulations: 300, seed: 7 });
    const b = runStress(ws, { simulations: 300, seed: 7 });
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
  });

  it("different seed → different results", () => {
    const a = runStress(ws, { simulations: 300, seed: 7 });
    const b = runStress(ws, { simulations: 300, seed: 8 });
    expect(JSON.stringify(a.strategies)).not.toBe(JSON.stringify(b.strategies));
  });

  it("aggregates are internally consistent", () => {
    const r = runStress(ws, { simulations: 500, seed: 11 });
    expect(r.strategies.length).toBe(buildStrategies(ws).length);
    for (const s of r.strategies) {
      expect(s.survivalProbability + s.failureRate).toBeCloseTo(1, 12);
      expect(s.troughHistogram.reduce((a, b) => a + b, 0)).toBe(500);
      expect(s.cashTrough.p5).toBeLessThanOrEqual(s.cashTrough.p25);
      expect(s.cashTrough.p25).toBeLessThanOrEqual(s.cashTrough.p50);
      expect(s.cashTrough.p50).toBeLessThanOrEqual(s.cashTrough.p75);
      expect(s.cashTrough.p75).toBeLessThanOrEqual(s.cashTrough.p95);
      expect(s.cashTrough.p95).toBeLessThanOrEqual(ws.costs.cashOnHand);
      expect(s.medianCashPath.length).toBe(r.horizonMonths);
    }
    // Static strategy never switches.
    expect(r.strategies[0].switchRate).toBe(0);
  });

  it("with zero-width uncertainty every run is identical", () => {
    const flat = {
      ...ws,
      factors: ws.factors.map((f) => ({ ...f, distribution: { kind: "triangular" as const, min: 0, mode: 0, max: 0 } })),
    };
    const r = runStress(flat, { simulations: 50, seed: 3 });
    for (const s of r.strategies) expect(s.cashTrough.p5).toBeCloseTo(s.cashTrough.p95, 6);
  });

  it("flags INSUFFICIENT_DATA instead of guessing", () => {
    const r = runStress({ ...ws, factors: [], engines: [] }, { simulations: 10 });
    expect(r.insufficientData).toContain("No revenue engines defined");
    expect(r.insufficientData).toContain("No uncertainty factors defined");
  });
});

describe("value-shift scoring", () => {
  const ws = demoWorkspace();
  const stress = runStress(ws, { simulations: 300, seed: 5 });

  it("scores lie in [0,1] and ranks are a permutation", () => {
    const s = scoreStrategies(ws, stress, ws.valueWeights);
    expect(s.map((x) => x.rank).sort()).toEqual(s.map((_, i) => i + 1));
    for (const x of s) {
      expect(x.score).toBeGreaterThanOrEqual(0);
      expect(x.score).toBeLessThanOrEqual(1);
    }
  });

  it("pure-EBITDA weighting ranks the highest-EBITDA strategy first; pure-survival ranks the safest first", () => {
    const e = scoreStrategies(ws, stress, { shortTermEbitda: 1, survivability: 0, customerTrust: 0, cashPreservation: 0 });
    const bestEbitda = [...stress.strategies].sort((a, b) => b.meanYear1Ebitda - a.meanYear1Ebitda)[0];
    expect(e[0].strategyId).toBe(bestEbitda.strategyId);
    const s = scoreStrategies(ws, stress, { shortTermEbitda: 0, survivability: 1, customerTrust: 0, cashPreservation: 0 });
    const safest = Math.max(...stress.strategies.map((x) => x.survivalProbability));
    expect(s[0].raw.survivability).toBe(safest);
  });

  it("is invariant to weight scale", () => {
    const a = scoreStrategies(ws, stress, { shortTermEbitda: 1, survivability: 2, customerTrust: 3, cashPreservation: 4 });
    const b = scoreStrategies(ws, stress, { shortTermEbitda: 10, survivability: 20, customerTrust: 30, cashPreservation: 40 });
    expect(a.map((x) => [x.strategyId, x.score.toFixed(12)])).toEqual(b.map((x) => [x.strategyId, x.score.toFixed(12)]));
  });
});
