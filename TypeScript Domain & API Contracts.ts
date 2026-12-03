// ============================================================================
// SHARED PRIMITIVES
// ============================================================================
export type UUID = string;
export type ISODateString = string;

export type HealthStatus =
  | 'NOMINAL'
  | 'LEAD_TIME_WARNING'
  | 'PNR_BREACHED'
  | 'ATP_BREACHED';

export type TriggerOperator = 'LT' | 'LTE' | 'GT' | 'GTE';
export type TriggerState = 'NOMINAL' | 'ARMED' | 'FIRED' | 'RESOLVED';

// ============================================================================
// MODULE 1: OPERATING BASELINE & ASSUMPTIONS
// ============================================================================
export interface WorkspaceBaseline {
  id: UUID;
  name: string;
  currencyCode: string;
  cashReserves: number;
  cashFloorMinimum: number;
  annualOperatingBudget: number;
  targetEbitdaMargin: number;
  planningHorizonMonths: number;
}

export interface RevenueEngine {
  id: UUID;
  workspaceId: UUID;
  name: string;
  channelSharePct: number;        // 0..1
  monthlyTopFunnelVolume: number; // V_0
  conversionRate: number;         // c_0 (0..1)
  avgAcv: number;                 // ACV
  grossMarginPct: number;         // g (0..1)
  fixedMonthlyOverhead: number;   // F
  variableCostPerLogo: number;    // v_var
  netRevenueRetentionPct: number; // e.g., 1.08
  buildLeadTimeMonths: number;    // L
}

export interface AssumptionRecord {
  id: UUID;
  workspaceId: UUID;
  linkedEngineId?: UUID;
  linkedBetId?: UUID;
  statement: string;
  treatedAsConstantVariable: string;
  origin: 'USER_EXPLICIT' | 'AI_EXTRACTED';
  status: 'UNVERIFIED' | 'VERIFIED' | 'CHALLENGED' | 'INVALIDATED';
  fragilityScore: 1 | 2 | 3 | 4 | 5;
  evidenceNotes?: string;
}

// ============================================================================
// MODULE 2: TIPPING-POINT & LEAD-TIME ENGINE CONTRACTS
// ============================================================================
export interface TippingPointConfig {
  engineId: UUID;
  maxPaybackMonths: number;       // P_max
  minContributionMarginPct: number;
  decayModel: 'EXPONENTIAL' | 'LINEAR';
  assumedMonthlyDecayRate: number; // r (0..1) for exponential, or fractional drop/mo
}

export interface SensitivityCell {
  parameter:
    | 'monthlyTopFunnelVolume'
    | 'conversionRate'
    | 'avgAcv'
    | 'grossMarginPct'
    | 'fixedMonthlyOverhead'
    | 'variableCostPerLogo';
  shockDeltaPct: -0.5 | -0.25 | -0.1 | 0.1 | 0.25 | 0.5;
  resultingPaybackMonths: number | null; // null = unit-negative / infinite payback
  resultingRunwayBufferMonths: number;
  breachesAtp: boolean;
}

export interface TippingPointEvaluation {
  engineId: UUID;
  evaluatedAt: ISODateString;
  baselineMonthlyLogos: number;     // N_0
  breakEvenLogoFloor: number;       // N_BE
  paybackLogoFloor: number;         // N_PB
  atpLogoFloor: number;             // N_ATP
  atpConversionFloor: number;       // c_ATP
  monthsToAtp: number | null;       // t_ATP
  pointOfNoReturnLogos: number;     // N_PNR
  runwayBufferMonths: number;       // B_runway = t_ATP - L
  status: HealthStatus;
  sensitivityMatrix: SensitivityCell[];
  mostFragileParameter: SensitivityCell['parameter'];
}

// ============================================================================
// MODULE 3 & 4: METRO PATHWAYS & LOCK-IN AUDITOR
// ============================================================================
export interface PathwayNode {
  id: UUID;
  code: string;
  name: string;
  colorHex: string;
  isPrimary: boolean;
  status: 'ACTIVE' | 'STANDBY' | 'EXECUTING' | 'RETIRED' | 'BLOCKED_LOCK_IN';
  startMonth: number;
  tippingMonth: number | null;
  estimatedMonthlyOpex: number;
  estimatedRevenueMultiplier: number;
  customerTrustIndex: number; // 0..100
}

export interface TransferStation {
  id: UUID;
  stationCode: string;
  label: string;
  fromPathwayId: UUID;
  toPathwayId: UUID;
  monthIndex: number;
  upfrontSwitchCost: number;
  switchLeadTimeMonths: number;
  activationConditionSummary: string;
  blockedByCommitmentIds: UUID[]; // Populated deterministically from Module 4
}

export interface LockInCommitment {
  id: UUID;
  name: string;
  commitmentType: 'VENDOR_CONTRACT' | 'INFRASTRUCTURE' | 'TECH_STACK' | 'TEAM_SKILL_SILO';
  remainingLiability: number;
  earlyExitPenalty: number;
  contractEndDate?: ISODateString;
  switchingLeadTimeMonths: number;
  dependentRevenuePct: number; // 0..1
  blockedTransferStationIds: UUID[];
  computedLockInScore: number; // 0..100
}

// ============================================================================
// MODULE 5: SIGNPOST TELEMETRY & TRIGGER ENGINE
// ============================================================================
export interface SignpostReading {
  periodKey: string;
  recordedAt: ISODateString;
  value: number;
  sourceSystem: string;
}

export interface TriggerRule {
  id: UUID;
  signpostId: UUID;
  transferStationId?: UUID;
  ruleName: string;
  operator: TriggerOperator;
  fireThreshold: number;
  consecutivePeriodsRequired: number;
  hysteresisBandPct: number;
  precommittedBudget: number;
  ownerName: string;
  currentState: TriggerState;
  currentStreak: number;
  checklistTemplate: Array<{ stepId: string; task: string; role: string; dueDays: number }>;
}

export interface TriggerEvaluationResult {
  ruleId: UUID;
  previousState: TriggerState;
  nextState: TriggerState;
  latestValue: number;
  streakCount: number;
  clearThreshold: number;
  stateChanged: boolean;
  unlockedBudget: number;
}

// ============================================================================
// MODULE 6: MONTE CARLO STRESS TEST & VALUE-SHIFT SIMULATOR
// ============================================================================
export interface ShockFactorConfig {
  factorKey: 'TRAFFIC_DRIFT' | 'SEAT_CONTRACTION' | 'CAC_INFLATION' | 'CHURN_SHOCK' | 'OPEX_INFLATION';
  meanMonthlyRate: number;
  stdDev: number;
  minBound: number;
  maxBound: number;
}

export interface MonteCarloRequest {
  workspaceId: UUID;
  rngSeed: number;
  trialCount: number;
  horizonMonths: number;
  shockFactors: ShockFactorConfig[];
  correlationMatrix: number[][]; // Symmetric positive-definite N x N
  lockInModeEnabled: boolean;
}

export interface PathwaySimulationSummary {
  pathwayId: UUID;
  survivalProbability: number;   // 0..1
  cashTroughP05: number;
  cashTroughP50: number;
  cashTroughP95: number;
  cashTroughCVaR05: number;      // Mean of worst 5% troughs
  medianEndEbitdaMargin: number;
  customerTrustIndex: number;
  failureRateDueToLockIn: number;
}

export interface ValueWeightProfile {
  shortTermEbitda: number;  // Sum of all 4 must equal 1.0
  fiveYearSurvival: number;
  customerTrust: number;
  cashPreservation: number;
}

export interface RankedPathwayScore {
  pathwayId: UUID;
  compositeUtilityScore: number; // 0..100
  rank: number;
  componentBreakdown: {
    ebitdaContribution: number;
    survivalContribution: number;
    trustContribution: number;
    cashContribution: number;
  };
}

// ============================================================================
// MODULE 7: EVIDENCE-BOUND AI RED-TEAM OUTPUT CONTRACT
// ============================================================================
export interface RedTeamCritiqueResponse {
  status: 'COMPLETE' | 'INSUFFICIENT_DATA';
  missingRequiredFields: string[];
  blindSpots: Array<{
    title: string;
    severity: 'HIGH' | 'CRITICAL';
    citedEntityIds: UUID[]; // Must reference actual workspace assumption/engine/commitment IDs
    singleFutureBiasExplanation: string;
    proposedSecondOrderCascade: string;
  }>;
  incentiveConflicts: Array<{
    conflictingKpi: string;
    citedSignpostId?: UUID;
    suppressionMechanism: string;
    governanceMitigation: string;
  }>;
  uncomfortableTradeOffs: string[];
}