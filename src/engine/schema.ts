// Strict runtime schema for the typed JSON store. Used to validate saves, JSON imports and webhooks.
import { z } from "zod";

const id = z.string().min(1).max(80);
const frac = z.number().min(0).max(1);
const nonneg = z.number().min(0);
const driver = z.enum(["topOfFunnel", "conversionRate", "revenuePerCustomerMonthly", "grossMargin", "monthlyChurn", "acquisitionSpendMonthly", "fixedOverheadMonthly"]);
const period = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, "period must be YYYY-MM");

export const ReadingInput = z.object({ signpostId: id, period, value: z.number().finite() });

export const WorkspaceSchema = z.object({
  id,
  name: z.string().min(1),
  industry: z.string(),
  currency: z.string().min(3).max(3),
  asOfPeriod: period,
  horizonQuarters: z.number().int().min(4).max(40),
  engines: z.array(
    z.object({
      id,
      name: z.string().min(1),
      model: z.enum(["subscription", "transactional"]),
      topOfFunnel: nonneg,
      conversionRate: frac,
      revenuePerCustomerMonthly: nonneg,
      grossMargin: frac,
      monthlyChurn: frac,
      acquisitionSpendMonthly: nonneg,
      fixedOverheadMonthly: nonneg,
      activeCustomers: nonneg,
      nrr: nonneg,
      notes: z.string().optional(),
    }),
  ),
  floors: z.object({ maxPaybackMonths: z.number().positive(), minLtvToCac: nonneg, minContributionMargin: z.number().min(-1).max(1), ltvHorizonMonths: z.number().int().min(1).max(240) }),
  costs: z.object({ cashOnHand: z.number(), corporateOverheadMonthly: nonneg, ebitdaTargetMonthly: z.number(), minimumCashFloor: z.number() }),
  bets: z.array(z.object({ id, name: z.string(), capital: nonneg, startMonth: z.number().int().min(0), durationMonths: z.number().int().min(1), expectedOutcome: z.string(), linkedEngineIds: z.array(id) })),
  assumptions: z.array(
    z.object({
      id,
      statement: z.string().min(1),
      kind: z.enum(["explicit", "implicit"]),
      fragility: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4), z.literal(5)]),
      verified: z.boolean(),
      linkedEngineIds: z.array(id),
      linkedDriver: driver.optional(),
      linkedSignpostIds: z.array(id),
      cascade: z.string().optional(),
      source: z.enum(["operator", "ai"]),
      evidence: z.string().optional(),
    }),
  ),
  leadTimes: z.array(
    z.object({ id, engineId: id, driver, alternativeName: z.string(), buildLeadMonths: nonneg, simulatedMonthlyDrift: z.number().min(-1).max(1), driftSignpostId: id.optional(), warningBufferMonths: nonneg }),
  ),
  pathways: z.array(
    z.object({
      id,
      name: z.string().min(1),
      color: z.string(),
      isPrimary: z.boolean(),
      startQuarter: z.number().int().min(0),
      tippingQuarter: z.number().int().min(0).nullable(),
      tippingFromLeadTimeId: id.optional(),
      description: z.string(),
      switchCost: nonneg,
      leadMonths: nonneg,
      effects: z.array(z.object({ engineId: id, driver, multiplier: nonneg })),
      factorExposure: z.record(z.string(), z.number().min(0).max(2)),
      trustScore: z.number().min(0).max(10),
    }),
  ),
  stations: z.array(
    z.object({
      id,
      fromPathwayId: id,
      toPathwayId: id,
      quarter: z.number().int().min(0),
      activationCondition: z.string(),
      triggerRuleId: id.optional(),
      upfrontBudget: nonneg,
      switchingLeadMonths: nonneg,
      simTrigger: z.object({ engineId: id, driver, adverseChangePct: z.number().min(0).max(5) }).optional(),
    }),
  ),
  lockIns: z.array(
    z.object({
      id,
      name: z.string().min(1),
      kind: z.enum(["contract", "infrastructure", "tech_dependency", "skill_concentration"]),
      counterparty: z.string().optional(),
      monthlyCost: nonneg,
      remainingMonths: nonneg,
      earlyExitPenalty: nonneg,
      switchingLeadMonths: nonneg,
      revenueDependency: frac,
      blocksStationIds: z.array(id),
      renegotiationDate: z.string().optional(),
    }),
  ),
  reopeningActions: z.array(z.object({ id, lockInId: id, description: z.string(), dueDate: z.string(), owner: z.string(), done: z.boolean(), unblocksStations: z.boolean() })),
  signposts: z.array(z.object({ id, name: z.string().min(1), unit: z.string(), classification: z.enum(["leading", "lagging"]), description: z.string(), linkedEngineId: id.optional() })),
  readings: z.array(z.object({ signpostId: id, period, value: z.number().finite(), source: z.enum(["manual", "csv", "webhook", "seed"]), recordedAt: z.string() })),
  triggers: z.array(
    z.object({
      id,
      name: z.string().min(1),
      signpostId: id,
      operator: z.enum(["<", "<=", ">", ">="]),
      threshold: z.number().finite(),
      consecutivePeriods: z.number().int().min(1).max(24),
      hysteresis: nonneg,
      contingencyBudget: nonneg,
      transferStationId: id.optional(),
      owner: z.string(),
      checklist: z.array(z.object({ id, text: z.string() })),
      enabled: z.boolean(),
    }),
  ),
  factors: z.array(
    z.object({
      id,
      name: z.string(),
      target: z.union([z.object({ kind: z.literal("driver"), driver, engineIds: z.array(id) }), z.object({ kind: z.literal("corporateOverhead") })]),
      distribution: z.object({ kind: z.enum(["triangular", "uniform", "normal"]), min: z.number(), mode: z.number(), max: z.number() }).refine((d) => d.min <= d.mode && d.mode <= d.max, "require min ≤ mode ≤ max"),
    }),
  ),
  stress: z.object({ simulations: z.number().int().min(100).max(20000), horizonMonths: z.number().int().min(6).max(120), seed: z.number().int(), correlations: z.record(z.string(), z.number().min(-1).max(1)) }),
  valueWeights: z.object({ shortTermEbitda: nonneg, survivability: nonneg, customerTrust: nonneg, cashPreservation: nonneg }),
  webhookToken: z.string().min(8),
  updatedAt: z.string(),
});

/** Referential integrity checks the schema cannot express. Returns human-readable errors. */
export function integrityErrors(ws: z.infer<typeof WorkspaceSchema>): string[] {
  const errs: string[] = [];
  const ids = (xs: { id: string }[]) => new Set(xs.map((x) => x.id));
  const engines = ids(ws.engines);
  const signposts = ids(ws.signposts);
  const pathways = ids(ws.pathways);
  const stations = ids(ws.stations);
  const lockIns = ids(ws.lockIns);
  const triggers = ids(ws.triggers);
  const leadTimes = ids(ws.leadTimes);
  const dupCheck = (name: string, xs: { id: string }[]) => {
    if (new Set(xs.map((x) => x.id)).size !== xs.length) errs.push(`Duplicate IDs in ${name}`);
  };
  for (const [n, xs] of Object.entries({ engines: ws.engines, signposts: ws.signposts, pathways: ws.pathways, stations: ws.stations, lockIns: ws.lockIns, triggers: ws.triggers, assumptions: ws.assumptions, factors: ws.factors }))
    dupCheck(n, xs as any);
  if (ws.pathways.filter((p) => p.isPrimary).length !== 1 && ws.pathways.length > 0) errs.push("Exactly one pathway must be primary");
  for (const l of ws.leadTimes) {
    if (!engines.has(l.engineId)) errs.push(`Lead time ${l.id}: unknown engine ${l.engineId}`);
    if (l.driftSignpostId && !signposts.has(l.driftSignpostId)) errs.push(`Lead time ${l.id}: unknown signpost ${l.driftSignpostId}`);
  }
  for (const p of ws.pathways) if (p.tippingFromLeadTimeId && !leadTimes.has(p.tippingFromLeadTimeId)) errs.push(`Pathway ${p.id}: unknown lead-time ${p.tippingFromLeadTimeId}`);
  for (const s of ws.stations) {
    if (!pathways.has(s.fromPathwayId) || !pathways.has(s.toPathwayId)) errs.push(`Station ${s.id}: unknown pathway`);
    if (s.triggerRuleId && !triggers.has(s.triggerRuleId)) errs.push(`Station ${s.id}: unknown trigger ${s.triggerRuleId}`);
  }
  for (const l of ws.lockIns) for (const s of l.blocksStationIds) if (!stations.has(s)) errs.push(`Lock-in ${l.id}: unknown station ${s}`);
  for (const a of ws.reopeningActions) if (!lockIns.has(a.lockInId)) errs.push(`Action ${a.id}: unknown lock-in ${a.lockInId}`);
  for (const t of ws.triggers) {
    if (!signposts.has(t.signpostId)) errs.push(`Trigger ${t.id}: unknown signpost ${t.signpostId}`);
    if (t.transferStationId && !stations.has(t.transferStationId)) errs.push(`Trigger ${t.id}: unknown station ${t.transferStationId}`);
  }
  for (const r of ws.readings) if (!signposts.has(r.signpostId)) errs.push(`Reading for unknown signpost ${r.signpostId}`);
  return errs.slice(0, 50);
}
