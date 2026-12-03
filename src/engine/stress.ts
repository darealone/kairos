// Deep-uncertainty Monte Carlo stress engine. Seeded, deterministic, correlated shocks via
// Gaussian copula (Cholesky), common random numbers across strategies.
import { ADVERSE } from "./economics";
import { blockedStations } from "./lockin";
import type { DriverKey, Pathway, RevenueEngine, TransferStation, UncertaintyFactor, Workspace } from "./types";

// ------------------------------------------------------------------ RNG & distributions

/** mulberry32: small, fast, fully deterministic 32-bit PRNG. */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Standard normal via Box–Muller (consumes two uniforms). */
export function normal(rng: () => number): number {
  let u = 0;
  while (u === 0) u = rng();
  const v = rng();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

/** Standard normal CDF (Abramowitz & Stegun 7.1.26 erf approximation, |err| < 1.5e-7). */
export function normCdf(z: number): number {
  const x = Math.abs(z) / Math.SQRT2;
  const t = 1 / (1 + 0.3275911 * x);
  const y = 1 - ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-x * x);
  return z >= 0 ? 0.5 * (1 + y) : 0.5 * (1 - y);
}

export function inverseTriangular(u: number, min: number, mode: number, max: number): number {
  if (max <= min) return min;
  const m = Math.min(max, Math.max(min, mode));
  const fc = (m - min) / (max - min);
  return u < fc ? min + Math.sqrt(u * (max - min) * (m - min)) : max - Math.sqrt((1 - u) * (max - min) * (max - m));
}

export function sampleFactor(f: UncertaintyFactor, z: number): number {
  const { kind, min, mode, max } = f.distribution;
  if (kind === "normal") return mode + z * ((max - min) / 6);
  const u = Math.min(1 - 1e-12, Math.max(1e-12, normCdf(z)));
  if (kind === "uniform") return min + u * (max - min);
  return inverseTriangular(u, min, mode, max);
}

/** Cholesky decomposition. If the matrix is not positive definite, off-diagonals are shrunk by 10% until it is. */
export function cholesky(m: number[][]): { L: number[][]; shrink: number } {
  const n = m.length;
  let shrink = 1;
  for (let attempt = 0; attempt < 60; attempt++) {
    const a = m.map((row, i) => row.map((v, j) => (i === j ? 1 : v * shrink)));
    const L = Array.from({ length: n }, () => new Array(n).fill(0));
    let ok = true;
    for (let i = 0; i < n && ok; i++) {
      for (let j = 0; j <= i; j++) {
        let s = a[i][j];
        for (let k = 0; k < j; k++) s -= L[i][k] * L[j][k];
        if (i === j) {
          if (s <= 1e-12) {
            ok = false;
            break;
          }
          L[i][i] = Math.sqrt(s);
        } else L[i][j] = s / L[j][j];
      }
    }
    if (ok) return { L, shrink };
    shrink *= 0.9;
  }
  return { L: m.map((_, i) => m.map((__, j) => (i === j ? 1 : 0))), shrink: 0 };
}

export function correlationMatrix(factors: UncertaintyFactor[], corr: Record<string, number>): number[][] {
  return factors.map((a, i) =>
    factors.map((b, j) => {
      if (i === j) return 1;
      const v = corr[`${a.id}|${b.id}`] ?? corr[`${b.id}|${a.id}`] ?? 0;
      return Math.max(-0.99, Math.min(0.99, v));
    }),
  );
}

// ------------------------------------------------------------------ Strategies

export interface Strategy {
  id: string;
  label: string;
  /** Ordered hops primary → … → target. Empty = stay on primary. */
  stationIds: string[];
  finalPathwayId: string;
}

/** Static primary + one adaptive strategy per reachable alternative (shortest station route). */
export function buildStrategies(ws: Workspace): Strategy[] {
  const primary = ws.pathways.find((p) => p.isPrimary) ?? ws.pathways[0];
  if (!primary) return [];
  const out: Strategy[] = [{ id: `static:${primary.id}`, label: `Static · ${primary.name}`, stationIds: [], finalPathwayId: primary.id }];
  const prev = new Map<string, { via: string; from: string }>();
  const seen = new Set([primary.id]);
  const queue = [primary.id];
  while (queue.length) {
    const cur = queue.shift()!;
    for (const s of ws.stations.filter((x) => x.fromPathwayId === cur).sort((a, b) => a.quarter - b.quarter || a.id.localeCompare(b.id))) {
      if (seen.has(s.toPathwayId) || !ws.pathways.some((p) => p.id === s.toPathwayId)) continue;
      seen.add(s.toPathwayId);
      prev.set(s.toPathwayId, { via: s.id, from: cur });
      queue.push(s.toPathwayId);
    }
  }
  for (const p of ws.pathways) {
    if (p.id === primary.id || !prev.has(p.id)) continue;
    const hops: string[] = [];
    let cur = p.id;
    while (prev.has(cur)) {
      const h = prev.get(cur)!;
      hops.unshift(h.via);
      cur = h.from;
    }
    out.push({ id: `adaptive:${p.id}`, label: `Adaptive → ${p.name}`, stationIds: hops, finalPathwayId: p.id });
  }
  return out;
}

// ------------------------------------------------------------------ Simulation

export interface StressOptions {
  simulations?: number;
  horizonMonths?: number;
  seed?: number;
  respectLockIns?: boolean;
}

export interface StrategyResult {
  strategyId: string;
  label: string;
  finalPathwayId: string;
  survivalProbability: number;
  failureRate: number;
  medianFailureMonth: number | null;
  cashTrough: { p5: number; p25: number; p50: number; p75: number; p95: number; mean: number };
  troughHistogram: number[];
  medianEndingCash: number;
  meanYear1Ebitda: number;
  switchRate: number;
  meanSwitchMonth: number | null;
  /** Median cash path (per month) for charting. */
  medianCashPath: number[];
}

export interface StressResult {
  seed: number;
  simulations: number;
  horizonMonths: number;
  correlationShrink: number;
  histogramEdges: number[];
  strategies: StrategyResult[];
  insufficientData: string[];
}

export function quantile(sorted: number[], q: number): number {
  if (sorted.length === 0) return NaN;
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}

interface SimDraw {
  annual: number[]; // per factor annual relative change
}

function driverValue(
  e: RevenueEngine,
  d: DriverKey,
  month: number,
  factors: UncertaintyFactor[],
  draw: SimDraw,
  pathway: Pathway | undefined,
): number {
  let v = e[d];
  if (pathway) for (const eff of pathway.effects) if (eff.engineId === e.id && eff.driver === d) v *= eff.multiplier;
  factors.forEach((f, i) => {
    if (f.target.kind === "driver" && f.target.driver === d && f.target.engineIds.includes(e.id)) {
      const exposure = pathway?.factorExposure?.[f.id] ?? 1;
      const a = Math.max(-0.99, draw.annual[i] * exposure);
      v *= Math.pow(1 + a, month / 12);
    }
  });
  if (d === "monthlyChurn" || d === "grossMargin" || d === "conversionRate") v = Math.min(1, Math.max(0, v));
  return Math.max(0, v);
}

function simulateOne(ws: Workspace, strategy: Strategy, draw: SimDraw, horizon: number, blocked: Map<string, string[]>) {
  const factors = ws.factors;
  const pmap = new Map(ws.pathways.map((p) => [p.id, p]));
  const smap = new Map(ws.stations.map((s) => [s.id, s]));
  const primary = ws.pathways.find((p) => p.isPrimary) ?? ws.pathways[0];
  let active: Pathway | undefined = primary;
  let hop = 0;
  let pendingSwitch: { at: number; to: Pathway } | null = null;
  let switchMonth: number | null = null;
  const customers = new Map(ws.engines.map((e) => [e.id, e.activeCustomers]));
  let cash = ws.costs.cashOnHand;
  let trough = cash;
  let failMonth: number | null = null;
  let year1Ebitda = 0;
  const path: number[] = [];

  for (let t = 0; t < horizon; t++) {
    let oneOff = 0;
    // Evaluate next hop trigger.
    if (!pendingSwitch && hop < strategy.stationIds.length) {
      const st = smap.get(strategy.stationIds[hop]) as TransferStation;
      let fire = false;
      if (st.simTrigger) {
        const e = ws.engines.find((x) => x.id === st.simTrigger!.engineId);
        if (e) {
          const base = e[st.simTrigger.driver];
          const now = driverValue(e, st.simTrigger.driver, t, factors, draw, active);
          const change = base === 0 ? 0 : now / base - 1;
          fire = ADVERSE[st.simTrigger.driver] === "down" ? change <= -st.simTrigger.adverseChangePct : change >= st.simTrigger.adverseChangePct;
        }
      } else fire = t >= st.quarter * 3;
      if (fire) {
        const to = pmap.get(st.toPathwayId)!;
        let lead = Math.max(st.switchingLeadMonths, to.leadMonths);
        oneOff += st.upfrontBudget + to.switchCost;
        for (const lid of blocked.get(st.id) ?? []) {
          const l = ws.lockIns.find((x) => x.id === lid)!;
          if (l.kind === "skill_concentration") lead += l.switchingLeadMonths;
          else oneOff += Math.min(l.earlyExitPenalty, l.monthlyCost * Math.max(0, l.remainingMonths - t) || l.earlyExitPenalty);
        }
        pendingSwitch = { at: t + Math.ceil(lead), to };
        if (switchMonth === null) switchMonth = t;
      }
    }
    if (pendingSwitch && t >= pendingSwitch.at) {
      active = pendingSwitch.to;
      pendingSwitch = null;
      hop++;
    }
    let ebitda = 0;
    for (const e of ws.engines) {
      const tof = driverValue(e, "topOfFunnel", t, factors, draw, active);
      const conv = driverValue(e, "conversionRate", t, factors, draw, active);
      const rev = driverValue(e, "revenuePerCustomerMonthly", t, factors, draw, active);
      const gm = driverValue(e, "grossMargin", t, factors, draw, active);
      const churn = driverValue(e, "monthlyChurn", t, factors, draw, active);
      const spend = driverValue(e, "acquisitionSpendMonthly", t, factors, draw, active);
      const ovh = driverValue(e, "fixedOverheadMonthly", t, factors, draw, active);
      const c = customers.get(e.id)! * (1 - churn) + tof * conv;
      customers.set(e.id, c);
      ebitda += c * rev * gm - spend - ovh;
    }
    let corp = ws.costs.corporateOverheadMonthly;
    factors.forEach((f, i) => {
      if (f.target.kind === "corporateOverhead") corp *= Math.pow(1 + Math.max(-0.99, draw.annual[i] * (active?.factorExposure?.[f.id] ?? 1)), t / 12);
    });
    ebitda -= corp;
    // Switch programs (upfront budget, pathway switch cost, exit penalties) are operating costs.
    ebitda -= oneOff;
    let capital = 0;
    for (const b of ws.bets) if (t >= b.startMonth && t < b.startMonth + Math.max(1, b.durationMonths)) capital += b.capital / Math.max(1, b.durationMonths);
    cash += ebitda - capital;
    if (t < 12) year1Ebitda += ebitda;
    trough = Math.min(trough, cash);
    if (failMonth === null && cash < ws.costs.minimumCashFloor) failMonth = t;
    path.push(cash);
  }
  return { trough, failMonth, endCash: cash, year1Ebitda, switchMonth, path };
}

export function runStress(ws: Workspace, opts: StressOptions = {}): StressResult {
  const simulations = Math.max(1, Math.floor(opts.simulations ?? ws.stress.simulations));
  const horizon = Math.max(1, Math.floor(opts.horizonMonths ?? ws.stress.horizonMonths));
  const seed = opts.seed ?? ws.stress.seed;
  const insufficientData: string[] = [];
  if (ws.engines.length === 0) insufficientData.push("No revenue engines defined");
  if (ws.factors.length === 0) insufficientData.push("No uncertainty factors defined");
  const strategies = buildStrategies(ws);
  if (strategies.length === 0) insufficientData.push("No pathways defined");
  const { L, shrink } = correlationMatrix(ws.factors, ws.stress.correlations).length
    ? cholesky(correlationMatrix(ws.factors, ws.stress.correlations))
    : { L: [] as number[][], shrink: 1 };
  const blocked = new Map<string, string[]>();
  if (opts.respectLockIns) for (const b of blockedStations(ws)) blocked.set(b.stationId, b.blockedBy);

  // Common random numbers: identical draws for every strategy.
  const rng = mulberry32(seed);
  const draws: SimDraw[] = [];
  for (let s = 0; s < simulations; s++) {
    const z = ws.factors.map(() => normal(rng));
    const corr = z.map((_, i) => L[i].reduce((acc, lij, j) => acc + lij * z[j], 0));
    draws.push({ annual: ws.factors.map((f, i) => sampleFactor(f, corr[i])) });
  }

  const raw = strategies.map((st) => draws.map((d) => simulateOne(ws, st, d, horizon, blocked)));
  const allTroughs = raw.flat().map((r) => r.trough);
  const lo = Math.min(...allTroughs, 0);
  const hi = Math.max(...allTroughs, ws.costs.cashOnHand);
  const bins = 24;
  const edges = Array.from({ length: bins + 1 }, (_, i) => lo + ((hi - lo) * i) / bins);

  const results: StrategyResult[] = strategies.map((st, si) => {
    const runs = raw[si];
    const troughs = runs.map((r) => r.trough).sort((a, b) => a - b);
    const fails = runs.filter((r) => r.failMonth !== null).map((r) => r.failMonth!).sort((a, b) => a - b);
    const ends = runs.map((r) => r.endCash).sort((a, b) => a - b);
    const switches = runs.filter((r) => r.switchMonth !== null).map((r) => r.switchMonth!);
    const hist = new Array(bins).fill(0);
    for (const t of troughs) hist[Math.min(bins - 1, Math.max(0, Math.floor(((t - lo) / (hi - lo || 1)) * bins)))]++;
    const medianCashPath = Array.from({ length: horizon }, (_, m) => quantile(runs.map((r) => r.path[m]).sort((a, b) => a - b), 0.5));
    return {
      strategyId: st.id,
      label: st.label,
      finalPathwayId: st.finalPathwayId,
      survivalProbability: 1 - fails.length / simulations,
      failureRate: fails.length / simulations,
      medianFailureMonth: fails.length ? quantile(fails, 0.5) : null,
      cashTrough: {
        p5: quantile(troughs, 0.05),
        p25: quantile(troughs, 0.25),
        p50: quantile(troughs, 0.5),
        p75: quantile(troughs, 0.75),
        p95: quantile(troughs, 0.95),
        mean: troughs.reduce((a, b) => a + b, 0) / simulations,
      },
      troughHistogram: hist,
      medianEndingCash: quantile(ends, 0.5),
      meanYear1Ebitda: runs.reduce((a, r) => a + r.year1Ebitda, 0) / simulations,
      switchRate: switches.length / simulations,
      meanSwitchMonth: switches.length ? switches.reduce((a, b) => a + b, 0) / switches.length : null,
      medianCashPath,
    };
  });
  return { seed, simulations, horizonMonths: horizon, correlationShrink: shrink, histogramEdges: edges, strategies: results, insufficientData };
}
