// Demo workspace (fictional mid-market B2B SaaS) and blank-company template.
import type { Signpost, SignpostReading, Workspace } from "./types";

const PERIODS = ["2026-02", "2026-03", "2026-04", "2026-05", "2026-06", "2026-07", "2026-08", "2026-09", "2026-10", "2026-11"];
const SEED_TS = "2026-11-30T12:00:00.000Z";

function series(signpostId: string, values: number[]): SignpostReading[] {
  return values.map((value, i) => ({ signpostId, period: PERIODS[i], value, source: "seed", recordedAt: SEED_TS }));
}

const signposts: Signpost[] = [
  { id: "SP-CTD", name: "Organic click-to-demo yield", unit: "%", classification: "leading", description: "Share of organic sessions that book a demo. Erodes when AI answer engines absorb high-intent queries.", linkedEngineId: "E-ORG" },
  { id: "SP-USAGE", name: "Pre-renewal seat activity (T-60d)", unit: "% active seats", classification: "leading", description: "Active seats 60 days before renewal; predicts seat contraction a quarter before it books.", linkedEngineId: "E-ENT" },
  { id: "SP-PAYBACK", name: "Blended CAC payback", unit: "months", classification: "leading", description: "Rolling 3-month blended CAC payback across paid + organic.", linkedEngineId: "E-PAID" },
  { id: "SP-CPC", name: "Paid CPC index", unit: "index (Feb=100)", classification: "leading", description: "Weighted cost-per-click across paid search & social.", linkedEngineId: "E-PAID" },
  { id: "SP-BRAND", name: "Branded search impressions", unit: "k / mo", classification: "leading", description: "Demand signal independent of generic organic rankings." },
  { id: "SP-ARR", name: "Closed-won new ARR", unit: "$k / mo", classification: "lagging", description: "Booked new ARR. Lags funnel decay by 1–2 quarters." },
  { id: "SP-CONTENT", name: "Content pieces published", unit: "pieces / mo", classification: "lagging", description: "Output volume of the content team (activity, not outcome)." },
  { id: "SP-RANK", name: "Top-10 keyword rankings", unit: "keywords", classification: "lagging", description: "Ranking count; can stay flat while clicks collapse." },
];

export function demoWorkspace(id = "demo-northwind"): Workspace {
  return {
    id,
    name: "Northwind Analytics (demo)",
    industry: "B2B SaaS · mid-market analytics",
    currency: "USD",
    asOfPeriod: "2026-11",
    horizonQuarters: 12,
    engines: [
      { id: "E-ORG", name: "Organic search & content", model: "subscription", topOfFunnel: 140000, conversionRate: 0.00042, revenuePerCustomerMonthly: 650, grossMargin: 0.8, monthlyChurn: 0.018, acquisitionSpendMonthly: 120000, fixedOverheadMonthly: 290000, activeCustomers: 1100, nrr: 1.04, notes: "Content team + SEO tooling in fixed overhead; freelance + distribution in spend." },
      { id: "E-PAID", name: "Paid acquisition", model: "subscription", topOfFunnel: 9000, conversionRate: 0.004, revenuePerCustomerMonthly: 600, grossMargin: 0.8, monthlyChurn: 0.022, acquisitionSpendMonthly: 120000, fixedOverheadMonthly: 45000, activeCustomers: 600, nrr: 1.0 },
      { id: "E-PART", name: "Partner / reseller channel", model: "subscription", topOfFunnel: 400, conversionRate: 0.06, revenuePerCustomerMonthly: 900, grossMargin: 0.62, monthlyChurn: 0.012, acquisitionSpendMonthly: 40000, fixedOverheadMonthly: 60000, activeCustomers: 500, nrr: 1.06, notes: "Gross margin net of 25% partner revenue share." },
      { id: "E-ENT", name: "Enterprise outbound", model: "subscription", topOfFunnel: 600, conversionRate: 0.012, revenuePerCustomerMonthly: 4200, grossMargin: 0.82, monthlyChurn: 0.008, acquisitionSpendMonthly: 160000, fixedOverheadMonthly: 220000, activeCustomers: 140, nrr: 1.12 },
    ],
    floors: { maxPaybackMonths: 12, minLtvToCac: 3, minContributionMargin: 0.25, ltvHorizonMonths: 36 },
    costs: { cashOnHand: 11_000_000, corporateOverheadMonthly: 1_080_000, ebitdaTargetMonthly: 150_000, minimumCashFloor: 2_000_000 },
    bets: [
      { id: "B-AI", name: "AI copilot add-on", capital: 1_200_000, startMonth: 0, durationMonths: 12, expectedOutcome: "+8% ARPA on 30% of base by month 18", linkedEngineIds: ["E-ORG", "E-PAID"] },
      { id: "B-EMEA", name: "EMEA expansion", capital: 800_000, startMonth: 6, durationMonths: 12, expectedOutcome: "120 new partner-sourced logos by month 24", linkedEngineIds: ["E-PART"] },
    ],
    assumptions: [
      { id: "A-1", statement: "Organic search keeps delivering ~140k qualified visitors/month.", kind: "implicit", fragility: 5, verified: false, linkedEngineIds: ["E-ORG"], linkedDriver: "topOfFunnel", linkedSignpostIds: ["SP-CTD", "SP-RANK"], cascade: "If AI answer engines absorb high-intent queries, rankings stay flat while clicks fall — the lagging ranking KPI masks decay and content spend keeps rising against a shrinking yield.", source: "operator" },
      { id: "A-2", statement: "Click-to-demo conversion is a stable property of our content, not of the search interface.", kind: "implicit", fragility: 5, verified: false, linkedEngineIds: ["E-ORG"], linkedDriver: "conversionRate", linkedSignpostIds: ["SP-CTD"], cascade: "Conversion decay raises organic CAC, which pushes more budget into paid, which raises paid CPC competition (A-3).", source: "operator" },
      { id: "A-3", statement: "Paid CAC stays within 10% of today's level.", kind: "explicit", fragility: 4, verified: false, linkedEngineIds: ["E-PAID"], linkedDriver: "acquisitionSpendMonthly", linkedSignpostIds: ["SP-CPC", "SP-PAYBACK"], cascade: "Paid is the default backstop for organic decline; if CPC inflates simultaneously the backstop fails exactly when needed.", source: "operator" },
      { id: "A-4", statement: "Enterprise seat counts only grow at renewal (NRR 112%).", kind: "implicit", fragility: 4, verified: false, linkedEngineIds: ["E-ENT"], linkedDriver: "monthlyChurn", linkedSignpostIds: ["SP-USAGE"], cascade: "Customers automating analyst work with AI need fewer seats; seat-based pricing converts productivity gains into contraction.", source: "operator" },
      { id: "A-5", statement: "Partner revenue share stays at 25%.", kind: "explicit", fragility: 2, verified: true, linkedEngineIds: ["E-PART"], linkedDriver: "grossMargin", linkedSignpostIds: [], source: "operator", evidence: "Contracted through 2028 with top-3 partners." },
      { id: "A-6", statement: "We can stand up an alternative channel within one quarter if needed.", kind: "implicit", fragility: 5, verified: false, linkedEngineIds: ["E-ORG"], linkedSignpostIds: [], cascade: "Realistic build lead time for a community/PLG funnel is 9 months; skill concentration in the growth team extends it further.", source: "operator" },
      { id: "A-7", statement: "Cloud infrastructure costs scale linearly with revenue.", kind: "implicit", fragility: 3, verified: false, linkedEngineIds: [], linkedSignpostIds: [], cascade: "The 3-year warehouse commit is fixed; if revenue contracts, infra becomes a growing share of COGS and gross margin compresses across all engines.", source: "operator" },
    ],
    leadTimes: [
      { id: "LT-ORG", engineId: "E-ORG", driver: "conversionRate", alternativeName: "Owned community + product-led funnel", buildLeadMonths: 9, simulatedMonthlyDrift: 0.03, driftSignpostId: "SP-CTD", warningBufferMonths: 6 },
      { id: "LT-PAID", engineId: "E-PAID", driver: "acquisitionSpendMonthly", alternativeName: "Partner co-marketing program", buildLeadMonths: 6, simulatedMonthlyDrift: 0.025, driftSignpostId: "SP-CPC", warningBufferMonths: 4 },
      { id: "LT-ENT", engineId: "E-ENT", driver: "monthlyChurn", alternativeName: "Hybrid usage-based pricing tier", buildLeadMonths: 12, simulatedMonthlyDrift: 0.02, warningBufferMonths: 6 },
    ],
    pathways: [
      { id: "PW-ORG", name: "Organic-led growth (current)", color: "#70C8BC", isPrimary: true, startQuarter: 0, tippingQuarter: null, tippingFromLeadTimeId: "LT-ORG", description: "Today's strategy: content/SEO as the primary acquisition engine, paid as backstop.", switchCost: 0, leadMonths: 0, effects: [], factorExposure: {}, trustScore: 6 },
      { id: "PW-COMM", name: "Owned community & PLG", color: "#AEBFFC", isPrimary: false, startQuarter: 0, tippingQuarter: null, description: "Free tier + practitioner community; demand captured on owned surfaces instead of search.", switchCost: 400_000, leadMonths: 9, effects: [{ engineId: "E-ORG", driver: "conversionRate", multiplier: 1.3 }, { engineId: "E-ORG", driver: "fixedOverheadMonthly", multiplier: 1.15 }], factorExposure: { "F-TRAFFIC": 0.45, "F-CONV": 0.5 }, trustScore: 8 },
      { id: "PW-USAGE", name: "Hybrid usage-based pricing", color: "#96C624", isPrimary: false, startQuarter: 1, tippingQuarter: null, description: "Platform fee + metered usage; decouples revenue from seat counts.", switchCost: 600_000, leadMonths: 12, effects: [{ engineId: "E-ENT", driver: "monthlyChurn", multiplier: 0.8 }, { engineId: "E-ORG", driver: "monthlyChurn", multiplier: 0.9 }, { engineId: "E-ENT", driver: "revenuePerCustomerMonthly", multiplier: 0.96 }], factorExposure: { "F-SEATS": 0.4 }, trustScore: 7 },
      { id: "PW-PART", name: "Partner-led distribution", color: "#F5EEDE", isPrimary: false, startQuarter: 2, tippingQuarter: null, description: "Shift growth budget from paid media into co-sell partners and marketplaces.", switchCost: 350_000, leadMonths: 6, effects: [{ engineId: "E-PART", driver: "topOfFunnel", multiplier: 2.0 }, { engineId: "E-PART", driver: "acquisitionSpendMonthly", multiplier: 1.6 }, { engineId: "E-PAID", driver: "acquisitionSpendMonthly", multiplier: 0.6 }, { engineId: "E-PAID", driver: "topOfFunnel", multiplier: 0.65 }], factorExposure: { "F-CPC": 0.3 }, trustScore: 6 },
    ],
    stations: [
      { id: "ST-1", fromPathwayId: "PW-ORG", toPathwayId: "PW-COMM", quarter: 0, activationCondition: "Click-to-demo yield < 1.6% for 3 consecutive months", triggerRuleId: "T-CTD", upfrontBudget: 400_000, switchingLeadMonths: 9, simTrigger: { engineId: "E-ORG", driver: "conversionRate", adverseChangePct: 0.12 } },
      { id: "ST-2", fromPathwayId: "PW-ORG", toPathwayId: "PW-USAGE", quarter: 2, activationCondition: "Pre-renewal seat activity < 75% for 2 consecutive months", triggerRuleId: "T-USAGE", upfrontBudget: 600_000, switchingLeadMonths: 12, simTrigger: { engineId: "E-ENT", driver: "monthlyChurn", adverseChangePct: 0.2 } },
      { id: "ST-3", fromPathwayId: "PW-ORG", toPathwayId: "PW-PART", quarter: 3, activationCondition: "Blended CAC payback > 10 months for 2 consecutive months", triggerRuleId: "T-PAYBACK", upfrontBudget: 350_000, switchingLeadMonths: 6, simTrigger: { engineId: "E-PAID", driver: "acquisitionSpendMonthly", adverseChangePct: 0.2 } },
      { id: "ST-4", fromPathwayId: "PW-COMM", toPathwayId: "PW-PART", quarter: 6, activationCondition: "Community-sourced pipeline plateaus below 30% of new ARR", upfrontBudget: 250_000, switchingLeadMonths: 6 },
      { id: "ST-5", fromPathwayId: "PW-USAGE", toPathwayId: "PW-PART", quarter: 8, activationCondition: "Usage revenue > 40% of new ARR (channel-ready packaging)", upfrontBudget: 200_000, switchingLeadMonths: 6 },
    ],
    lockIns: [
      { id: "LI-DW", name: "Cloud data warehouse 3-yr commit", kind: "contract", counterparty: "Warehouse vendor", monthlyCost: 85_000, remainingMonths: 26, earlyExitPenalty: 900_000, switchingLeadMonths: 8, revenueDependency: 0.35, blocksStationIds: [], renegotiationDate: "2027-03-01" },
      { id: "LI-BILL", name: "Monolithic seat-based billing system", kind: "tech_dependency", monthlyCost: 22_000, remainingMonths: 30, earlyExitPenalty: 450_000, switchingLeadMonths: 10, revenueDependency: 0.95, blocksStationIds: ["ST-2"] },
      { id: "LI-EXCL", name: "Exclusive EMEA reseller agreement", kind: "contract", counterparty: "EMEA reseller", monthlyCost: 0, remainingMonths: 20, earlyExitPenalty: 600_000, switchingLeadMonths: 4, revenueDependency: 0.12, blocksStationIds: ["ST-3"], renegotiationDate: "2027-04-15" },
      { id: "LI-SKILL", name: "Growth team skill concentration (SEO-only)", kind: "skill_concentration", monthlyCost: 0, remainingMonths: 18, earlyExitPenalty: 0, switchingLeadMonths: 6, revenueDependency: 0.28, blocksStationIds: ["ST-1"] },
    ],
    reopeningActions: [
      { id: "RA-1", lockInId: "LI-DW", description: "Renegotiate warehouse commit to consumption tier at mid-term review", dueDate: "2027-03-01", owner: "CFO", done: false, unblocksStations: false },
      { id: "RA-2", lockInId: "LI-BILL", description: "Extract usage-metering service from billing monolith", dueDate: "2027-06-30", owner: "VP Engineering", done: false, unblocksStations: true },
      { id: "RA-3", lockInId: "LI-SKILL", description: "Cross-train 3 marketers on community ops & lifecycle", dueDate: "2027-02-15", owner: "VP Growth", done: false, unblocksStations: true },
      { id: "RA-4", lockInId: "LI-EXCL", description: "Negotiate non-exclusive marketplace carve-out", dueDate: "2027-04-15", owner: "Head of Partnerships", done: false, unblocksStations: true },
    ],
    signposts,
    readings: [
      ...series("SP-CTD", [1.9, 1.86, 1.82, 1.76, 1.72, 1.68, 1.63, 1.58, 1.54, 1.49]),
      ...series("SP-USAGE", [82, 81, 82, 80, 79, 79, 77, 76, 76, 74]),
      ...series("SP-PAYBACK", [7.1, 7.3, 7.4, 7.8, 8.0, 8.3, 8.5, 8.9, 9.1, 9.4]),
      ...series("SP-CPC", [100, 102, 105, 108, 110, 114, 118, 121, 126, 131]),
      ...series("SP-BRAND", [212, 215, 210, 218, 214, 216, 213, 219, 217, 215]),
      ...series("SP-ARR", [410, 395, 430, 400, 415, 405, 398, 420, 388, 402]),
      ...series("SP-CONTENT", [42, 43, 44, 44, 45, 46, 46, 47, 48, 48]),
      ...series("SP-RANK", [1250, 1262, 1248, 1255, 1260, 1251, 1258, 1249, 1253, 1256]),
    ],
    triggers: [
      {
        id: "T-CTD", name: "Organic yield decay", signpostId: "SP-CTD", operator: "<", threshold: 1.6, consecutivePeriods: 3, hysteresis: 0.05, contingencyBudget: 400_000, transferStationId: "ST-1", owner: "VP Growth", enabled: true,
        checklist: [
          { id: "c1", text: "Release $400k contingency to community/PLG workstream (CFO sign-off)" },
          { id: "c2", text: "Freeze net-new SEO content commissioning; redeploy 2 writers to community" },
          { id: "c3", text: "Stand up free tier spec + metering requirements (PM, 2 weeks)" },
          { id: "c4", text: "Launch practitioner community MVP; target 1,500 members in 90 days" },
          { id: "c5", text: "Re-baseline organic engine floors and report at next board" },
        ],
      },
      {
        id: "T-USAGE", name: "Seat contraction early warning", signpostId: "SP-USAGE", operator: "<", threshold: 75, consecutivePeriods: 2, hysteresis: 1, contingencyBudget: 600_000, transferStationId: "ST-2", owner: "CRO", enabled: true,
        checklist: [
          { id: "c1", text: "Run renewal-risk review on top 40 enterprise accounts" },
          { id: "c2", text: "Approve usage-metering extraction (RA-2) as P0" },
          { id: "c3", text: "Pilot hybrid platform+usage pricing with 5 design partners" },
        ],
      },
      {
        id: "T-PAYBACK", name: "Payback drift", signpostId: "SP-PAYBACK", operator: ">", threshold: 10, consecutivePeriods: 2, hysteresis: 0.3, contingencyBudget: 350_000, transferStationId: "ST-3", owner: "CMO", enabled: true,
        checklist: [
          { id: "c1", text: "Cut lowest-quartile paid campaigns by 40%" },
          { id: "c2", text: "Reallocate savings to partner co-marketing MDF" },
          { id: "c3", text: "Trigger EMEA exclusivity renegotiation (RA-4)" },
        ],
      },
    ],
    factors: [
      { id: "F-TRAFFIC", name: "Organic traffic decline (AI answer engines)", target: { kind: "driver", driver: "topOfFunnel", engineIds: ["E-ORG"] }, distribution: { kind: "triangular", min: -0.55, mode: -0.25, max: 0.05 } },
      { id: "F-CONV", name: "Search-to-demo conversion pressure", target: { kind: "driver", driver: "conversionRate", engineIds: ["E-ORG", "E-PAID"] }, distribution: { kind: "triangular", min: -0.35, mode: -0.1, max: 0.05 } },
      { id: "F-SEATS", name: "Seat contraction (churn pressure)", target: { kind: "driver", driver: "monthlyChurn", engineIds: ["E-ORG", "E-PAID", "E-PART", "E-ENT"] }, distribution: { kind: "triangular", min: -0.05, mode: 0.2, max: 0.6 } },
      { id: "F-CPC", name: "Paid CPC inflation", target: { kind: "driver", driver: "acquisitionSpendMonthly", engineIds: ["E-PAID"] }, distribution: { kind: "triangular", min: 0, mode: 0.15, max: 0.45 } },
      { id: "F-COST", name: "Cost inflation (corporate overhead)", target: { kind: "corporateOverhead" }, distribution: { kind: "triangular", min: 0, mode: 0.05, max: 0.14 } },
    ],
    stress: {
      simulations: 1000,
      horizonMonths: 36,
      seed: 20261203,
      correlations: { "F-TRAFFIC|F-CONV": 0.6, "F-TRAFFIC|F-SEATS": -0.4, "F-CONV|F-SEATS": -0.3, "F-CPC|F-COST": 0.3 },
    },
    valueWeights: { shortTermEbitda: 0.4, survivability: 0.3, customerTrust: 0.15, cashPreservation: 0.15 },
    webhookToken: "demo-token-change-me",
    updatedAt: SEED_TS,
  };
}

export interface BlankSetup {
  name: string;
  industry: string;
  currency: string;
  asOfPeriod: string;
  cashOnHand: number;
  corporateOverheadMonthly: number;
  minimumCashFloor: number;
  engineName: string;
}

export function blankWorkspace(id: string, s: BlankSetup, token: string): Workspace {
  return {
    id,
    name: s.name,
    industry: s.industry,
    currency: s.currency,
    asOfPeriod: s.asOfPeriod,
    horizonQuarters: 12,
    engines: [
      { id: "E-1", name: s.engineName || "Primary engine", model: "subscription", topOfFunnel: 0, conversionRate: 0, revenuePerCustomerMonthly: 0, grossMargin: 0.7, monthlyChurn: 0.02, acquisitionSpendMonthly: 0, fixedOverheadMonthly: 0, activeCustomers: 0, nrr: 1 },
    ],
    floors: { maxPaybackMonths: 12, minLtvToCac: 3, minContributionMargin: 0.2, ltvHorizonMonths: 36 },
    costs: { cashOnHand: s.cashOnHand, corporateOverheadMonthly: s.corporateOverheadMonthly, ebitdaTargetMonthly: 0, minimumCashFloor: s.minimumCashFloor },
    bets: [],
    assumptions: [],
    leadTimes: [],
    pathways: [{ id: "PW-1", name: "Current strategy", color: "#70C8BC", isPrimary: true, startQuarter: 0, tippingQuarter: null, description: "", switchCost: 0, leadMonths: 0, effects: [], factorExposure: {}, trustScore: 5 }],
    stations: [],
    lockIns: [],
    reopeningActions: [],
    signposts: [],
    readings: [],
    triggers: [],
    factors: [],
    stress: { simulations: 1000, horizonMonths: 36, seed: 1, correlations: {} },
    valueWeights: { shortTermEbitda: 0.25, survivability: 0.25, customerTrust: 0.25, cashPreservation: 0.25 },
    webhookToken: token,
    updatedAt: new Date().toISOString(),
  };
}
