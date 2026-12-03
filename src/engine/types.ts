// Canonical typed JSON store for a DAPP workspace.
// Every entity has a stable string ID so AI output and audit records can cite it.

export type ID = string;

/** Drivers of an engine that can drift. All are numeric fields on RevenueEngine. */
export type DriverKey =
  | "topOfFunnel"
  | "conversionRate"
  | "revenuePerCustomerMonthly"
  | "grossMargin"
  | "monthlyChurn"
  | "acquisitionSpendMonthly"
  | "fixedOverheadMonthly";

export interface RevenueEngine {
  id: ID;
  name: string;
  model: "subscription" | "transactional";
  /** Monthly qualified volume entering the funnel (visitors, leads, partner referrals). */
  topOfFunnel: number;
  /** Fraction of topOfFunnel that becomes a paying customer (0..1). */
  conversionRate: number;
  /** Subscription: ACV/12. Transactional: AOV × orders per month. */
  revenuePerCustomerMonthly: number;
  /** Gross margin 0..1 */
  grossMargin: number;
  /** Monthly logo churn / lapse 0..1 */
  monthlyChurn: number;
  /** Monthly variable acquisition spend (media, commissions, SDR cost) → drives CAC. */
  acquisitionSpendMonthly: number;
  /** Fixed monthly overhead attributable to this engine (team, tooling). */
  fixedOverheadMonthly: number;
  /** Customers currently active on this engine (used for cash projections). */
  activeCustomers: number;
  /** Net revenue retention, annual, informational (e.g. 1.08). */
  nrr: number;
  notes?: string;
}

export interface ViabilityFloors {
  /** CAC payback must be ≤ this many months. */
  maxPaybackMonths: number;
  /** LTV:CAC must be ≥ this ratio. */
  minLtvToCac: number;
  /** Cohort contribution margin must be ≥ this fraction (can be 0 for break-even). */
  minContributionMargin: number;
  /** Lifetime horizon cap for LTV in months. */
  ltvHorizonMonths: number;
}

export interface CostStructure {
  cashOnHand: number;
  /** Corporate fixed overhead not attributed to any engine (G&A, R&D core). */
  corporateOverheadMonthly: number;
  ebitdaTargetMonthly: number;
  /** Minimum cash balance considered survivable (failure if breached in simulation). */
  minimumCashFloor: number;
}

export interface StrategicBet {
  id: ID;
  name: string;
  capital: number;
  startMonth: number;
  durationMonths: number;
  expectedOutcome: string;
  linkedEngineIds: ID[];
}

export interface Assumption {
  id: ID;
  statement: string;
  kind: "explicit" | "implicit";
  /** 1 (robust) .. 5 (fragile) */
  fragility: 1 | 2 | 3 | 4 | 5;
  verified: boolean;
  linkedEngineIds: ID[];
  linkedDriver?: DriverKey;
  linkedSignpostIds: ID[];
  /** Second-order cascade: how a shift here alters relationships elsewhere. */
  cascade?: string;
  source: "operator" | "ai";
  evidence?: string;
}

export interface LeadTimeConfig {
  id: ID;
  engineId: ID;
  driver: DriverKey;
  /** Name of the alternative being built (channel, supplier, model). */
  alternativeName: string;
  buildLeadMonths: number;
  /** Simulated adverse drift per month, as a fraction of the current value (compounded). */
  simulatedMonthlyDrift: number;
  /** If set, estimate drift from this signpost's readings instead of the simulated value. */
  driftSignpostId?: ID;
  /** Months of buffer before PONR that raise a lead-time warning. */
  warningBufferMonths: number;
}

export interface Pathway {
  id: ID;
  name: string;
  color: string;
  isPrimary: boolean;
  /** Quarter index where this line becomes available (0-based). */
  startQuarter: number;
  /** Manual tipping quarter (sell-by date). Null = derive from linked lead-time config or none. */
  tippingQuarter: number | null;
  /** Derive tipping quarter from this lead-time config's months-to-ATP. */
  tippingFromLeadTimeId?: ID;
  description: string;
  /** Simulation effects once active. */
  switchCost: number;
  leadMonths: number;
  effects: { engineId: ID; driver: DriverKey; multiplier: number }[];
  /** Fraction of each uncertainty factor's shock felt on this pathway (default 1). */
  factorExposure: Record<ID, number>;
  /** Leadership-scored customer trust impact 0..10 (human input). */
  trustScore: number;
}

export interface TransferStation {
  id: ID;
  fromPathwayId: ID;
  toPathwayId: ID;
  quarter: number;
  activationCondition: string;
  triggerRuleId?: ID;
  upfrontBudget: number;
  switchingLeadMonths: number;
  /** Simulation: switch when engine driver moves adversely by this fraction from baseline. */
  simTrigger?: { engineId: ID; driver: DriverKey; adverseChangePct: number };
}

export interface LockIn {
  id: ID;
  name: string;
  kind: "contract" | "infrastructure" | "tech_dependency" | "skill_concentration";
  counterparty?: string;
  monthlyCost: number;
  remainingMonths: number;
  earlyExitPenalty: number;
  switchingLeadMonths: number;
  /** Fraction of company revenue that depends on this asset (0..1). */
  revenueDependency: number;
  /** Transfer stations this lock-in blocks while active. */
  blocksStationIds: ID[];
  renegotiationDate?: string;
}

export interface OptionReopeningAction {
  id: ID;
  lockInId: ID;
  description: string;
  dueDate: string;
  owner: string;
  done: boolean;
  /** When done, the linked lock-in no longer blocks stations. */
  unblocksStations: boolean;
}

export interface Signpost {
  id: ID;
  name: string;
  unit: string;
  classification: "leading" | "lagging";
  description: string;
  linkedEngineId?: ID;
}

export interface SignpostReading {
  signpostId: ID;
  /** ISO period key, e.g. "2026-07" — sortable lexicographically. */
  period: string;
  value: number;
  source: "manual" | "csv" | "webhook" | "seed";
  recordedAt: string;
}

export type ComparisonOp = "<" | "<=" | ">" | ">=";

export interface ChecklistStep {
  id: ID;
  text: string;
}

export interface TriggerRule {
  id: ID;
  name: string;
  signpostId: ID;
  operator: ComparisonOp;
  threshold: number;
  consecutivePeriods: number;
  /** Hysteresis band (absolute units). A reading must clear threshold by this much to reset. */
  hysteresis: number;
  contingencyBudget: number;
  transferStationId?: ID;
  owner: string;
  checklist: ChecklistStep[];
  enabled: boolean;
}

export type DistributionKind = "triangular" | "uniform" | "normal";

export interface UncertaintyFactor {
  id: ID;
  name: string;
  /** What the factor shocks: an engine driver across listed engines, or corporate overhead. */
  target: { kind: "driver"; driver: DriverKey; engineIds: ID[] } | { kind: "corporateOverhead" };
  /** Annual relative change: e.g. min -0.4 mode -0.15 max 0.05 for traffic. */
  distribution: { kind: DistributionKind; min: number; mode: number; max: number };
}

export interface ValueWeights {
  shortTermEbitda: number;
  survivability: number;
  customerTrust: number;
  cashPreservation: number;
}

export interface StressConfig {
  simulations: number;
  horizonMonths: number;
  seed: number;
  /** Correlation matrix among uncertainty factors, keyed `${a}|${b}` (symmetric). */
  correlations: Record<string, number>;
}

export interface Workspace {
  id: ID;
  name: string;
  industry: string;
  currency: string;
  /** Period key for "now", e.g. "2026-12". */
  asOfPeriod: string;
  horizonQuarters: number;
  engines: RevenueEngine[];
  floors: ViabilityFloors;
  costs: CostStructure;
  bets: StrategicBet[];
  assumptions: Assumption[];
  leadTimes: LeadTimeConfig[];
  pathways: Pathway[];
  stations: TransferStation[];
  lockIns: LockIn[];
  reopeningActions: OptionReopeningAction[];
  signposts: Signpost[];
  readings: SignpostReading[];
  triggers: TriggerRule[];
  factors: UncertaintyFactor[];
  stress: StressConfig;
  valueWeights: ValueWeights;
  /** Token required by the webhook ingestion endpoint. */
  webhookToken: string;
  updatedAt: string;
}

/** Append-only event log (audit, trigger fires, checklist, dissent). */
export type EventType =
  | "audit.change"
  | "trigger.fired"
  | "trigger.reset"
  | "checklist.step"
  | "dissent.signal"
  | "dissent.resolution"
  | "snapshot.created"
  | "pathway.switch"
  | "ingest.readings"
  | "ai.redteam"
  | "ai.extraction";

export interface LedgerEvent {
  id: number;
  workspaceId: ID;
  type: EventType;
  actor: string;
  createdAt: string;
  payload: any;
}
