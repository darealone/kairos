// Evidence-bound LLM layer. The model never computes numbers: it receives deterministic
// results already calculated, must return structured JSON citing workspace IDs, and any item
// without valid citations is rejected server-side.
import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { z } from "zod";
import type { WorkspaceAnalysis } from "../engine/analyze";
import type { Workspace } from "../engine/types";

export const MODEL = process.env.DAPP_LLM_MODEL || "claude-opus-5-5";

export class LlmNotConfigured extends Error {
  code = "LLM_NOT_CONFIGURED";
}

let client: Anthropic | null = null;
function getClient(): Anthropic {
  if (!process.env.ANTHROPIC_API_KEY && !process.env.ANTHROPIC_AUTH_TOKEN) {
    throw new LlmNotConfigured("Set ANTHROPIC_API_KEY in .env to enable red-teaming and assumption extraction.");
  }
  client ??= new Anthropic();
  return client;
}

export function llmConfigured() {
  return Boolean(process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN);
}

/** Every citeable ID in the workspace. */
export function citeableIds(ws: Workspace): Set<string> {
  const s = new Set<string>();
  const add = (xs: { id: string }[]) => xs.forEach((x) => s.add(x.id));
  add(ws.engines);
  add(ws.assumptions);
  add(ws.signposts);
  add(ws.triggers);
  add(ws.pathways);
  add(ws.stations);
  add(ws.lockIns);
  add(ws.reopeningActions);
  add(ws.leadTimes);
  add(ws.factors);
  add(ws.bets);
  return s;
}

/** Compact, ID-labelled context. All numbers are pre-computed by the deterministic engines. */
export function buildContext(ws: Workspace, a: WorkspaceAnalysis) {
  const lastReadings = (sid: string) =>
    ws.readings
      .filter((r) => r.signpostId === sid)
      .sort((x, y) => (x.period < y.period ? -1 : 1))
      .slice(-12)
      .map((r) => [r.period, r.value]);
  return {
    company: { name: ws.name, industry: ws.industry, currency: ws.currency, asOf: ws.asOfPeriod, costs: ws.costs, viabilityFloors: ws.floors, valueWeights: ws.valueWeights },
    engines: ws.engines.map((e) => {
      const ea = a.engines.find((x) => x.engineId === e.id)!;
      return {
        id: e.id,
        name: e.name,
        inputs: e,
        computed: {
          viable: ea.viable,
          paybackMonths: ea.metrics.paybackMonths,
          ltvToCac: ea.metrics.ltvToCac,
          contributionMargin: ea.metrics.contributionMargin,
          currentMonthlyContribution: ea.metrics.currentMonthlyContribution,
          failingFloors: ea.checks.filter((c) => !c.pass).map((c) => c.label),
          tippingPoints: ea.tippingPoints.map((t) => ({ driver: t.driver, status: t.status, threshold: t.threshold, changePct: t.changePct, bindingRule: t.bindingRule })),
        },
      };
    }),
    leadTimes: a.leadTimes.map((l) => ({ id: l.configId, engineId: l.engineId, driver: l.driver, status: l.status, drift: l.drift, driftSource: l.driftSource, monthsToAtp: l.monthsToAtp, pointOfNoReturnMonths: l.pointOfNoReturnMonths, buildLeadMonths: l.buildLeadMonths })),
    assumptions: ws.assumptions,
    signposts: ws.signposts.map((s) => ({ ...s, recentReadings: lastReadings(s.id), computed: a.signposts.find((x) => x.signpostId === s.id) })),
    triggers: ws.triggers.map((t) => ({ ...t, computed: a.triggers.find((x) => x.ruleId === t.id) && { state: a.triggers.find((x) => x.ruleId === t.id)!.state, streak: a.triggers.find((x) => x.ruleId === t.id)!.streak } })),
    pathways: ws.pathways.map((p) => ({ id: p.id, name: p.name, isPrimary: p.isPrimary, description: p.description, trustScore: p.trustScore, computedTippingQuarter: a.pathways.tippingQuarter[p.id] })),
    stations: ws.stations.map((s) => ({ ...s, computedStatusUnderLockIn: a.pathways.stations[s.id]?.status })),
    lockIns: ws.lockIns.map((l) => ({ ...l, computed: a.lockIns.find((x) => x.lockInId === l.id) })),
    reopeningActions: ws.reopeningActions,
    uncertaintyFactors: ws.factors,
    strategicBets: ws.bets,
    deadEndPathways: a.pathways.deadEndPathwayIds,
  };
}

/** Round floats for the prompt only (engine math is untouched) so the model quotes readable figures. */
function roundForPrompt(_k: string, v: unknown) {
  if (typeof v !== "number" || Number.isInteger(v) || !Number.isFinite(v)) return v;
  return Math.abs(v) >= 100 ? Math.round(v) : Number(v.toPrecision(3));
}

const EVIDENCE_RULES = `Rules you must follow:
- Every item MUST cite the exact IDs (e.g. "E-ORG", "A-3", "SP-CTD", "T-USAGE", "LI-BILL") of the workspace objects it relies on, in citedIds. Only use IDs that appear in the context.
- Do NOT perform arithmetic, estimate, or invent any metric. You may quote numbers that appear in the context verbatim, labelled with the ID they come from. All quantitative evaluation is done by deterministic code.
- If the context lacks the data needed to support a point, set status to "INSUFFICIENT_DATA" and list what is missing in missingData rather than guessing.
- Be specific and adversarial. Generic advice is worthless.
- Refer to people by their role (e.g. "the VP Growth"). Never assume gender: use "they" or repeat the role.`;

// ------------------------------------------------------------------ Red team

const Critique = z.object({
  title: z.string(),
  category: z.enum(["single_future_bias", "kpi_incentive_conflict", "hidden_assumption", "lock_in", "signpost_gap", "lead_time", "cascade", "trigger_design", "other"]),
  attack: z.string(),
  severity: z.number().int().min(1).max(5),
  citedIds: z.array(z.string()),
  quotedEvidence: z.array(z.string()),
  recommendedTest: z.string(),
  status: z.enum(["SUPPORTED", "INSUFFICIENT_DATA"]),
  missingData: z.array(z.string()),
});
const RedTeamOut = z.object({ verdict: z.string(), critiques: z.array(Critique) });
export type RedTeamResult = z.infer<typeof RedTeamOut> & { rejected: (z.infer<typeof Critique> & { reason: string })[]; model: string };

const RED_TEAM_SYSTEM = `You are an adversarial strategy red team for a company using Dynamic Adaptive Policy Pathways (DAPP).
Your job is to attack the plan before the market does. Specifically:
1. Expose single-future bias: where the plan only works if one future happens.
2. Question whether current KPIs (especially lagging ones) reward ignoring early decay in leading signposts.
3. Stress-test incentive conflicts between owners of triggers, budgets and engines.
4. Find hidden assumptions treated as constants, unmonitored cascades, triggers that will fire too late relative to build lead times, and lock-ins that silently block exits.
${EVIDENCE_RULES}`;

export async function runRedTeam(ws: Workspace, analysis: WorkspaceAnalysis, focus?: string): Promise<RedTeamResult> {
  const c = getClient();
  const ctx = buildContext(ws, analysis);
  const msg = await c.beta.messages.stream({
    model: MODEL,
    max_tokens: 16000,
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    system: RED_TEAM_SYSTEM,
    output_config: { effort: "high", format: betaZodOutputFormat(RedTeamOut) },
    messages: [
      {
        role: "user",
        content: `Workspace state (JSON, all numbers pre-computed):\n${JSON.stringify(ctx, roundForPrompt)}\n\n${focus ? `Focus the attack on: ${focus}\n\n` : ""}Return 5–10 critiques ranked by severity.`,
      },
    ],
  } as any).finalMessage();
  if (msg.stop_reason === "refusal") throw new Error("The model declined this request.");
  const out = msg.parsed_output as z.infer<typeof RedTeamOut> | null;
  if (!out) throw new Error(msg.stop_reason === "max_tokens" ? "Model output was cut off (max_tokens)." : "Model returned no parseable output.");
  return { verdict: out.verdict, ...enforceCitations(ws, out.critiques), model: msg.model };
}

/** Evidence gate: drop critiques with no valid workspace ID, strip unknown IDs, rank by severity. Pure, so it is unit-tested. */
export function enforceCitations(ws: Workspace, critiques: z.infer<typeof Critique>[]): Pick<RedTeamResult, "critiques" | "rejected"> {
  const valid = citeableIds(ws);
  const kept: z.infer<typeof Critique>[] = [];
  const rejected: RedTeamResult["rejected"] = [];
  for (const cr of critiques) {
    const good = cr.citedIds.filter((i) => valid.has(i));
    const bad = cr.citedIds.filter((i) => !valid.has(i));
    if (good.length === 0) rejected.push({ ...cr, reason: "No valid workspace IDs cited" });
    else kept.push({ ...cr, citedIds: good, missingData: bad.length ? [...cr.missingData, `Unknown IDs removed: ${bad.join(", ")}`] : cr.missingData });
  }
  kept.sort((a, b) => b.severity - a.severity);
  return { critiques: kept, rejected };
}

// ------------------------------------------------------------------ Assumption extraction

const Extracted = z.object({
  statement: z.string(),
  kind: z.enum(["explicit", "implicit"]),
  fragility: z.number().int().min(1).max(5),
  linkedEngineIds: z.array(z.string()),
  linkedDriver: z.enum(["topOfFunnel", "conversionRate", "revenuePerCustomerMonthly", "grossMargin", "monthlyChurn", "acquisitionSpendMonthly", "fixedOverheadMonthly", "none"]),
  linkedSignpostIds: z.array(z.string()),
  cascade: z.string(),
  citedIds: z.array(z.string()),
  status: z.enum(["SUPPORTED", "INSUFFICIENT_DATA"]),
  missingData: z.array(z.string()),
});
const ExtractOut = z.object({ assumptions: z.array(Extracted) });
export type ExtractResult = { proposals: z.infer<typeof Extracted>[]; rejected: (z.infer<typeof Extracted> & { reason: string })[]; model: string };

const EXTRACT_SYSTEM = `You are an assumption auditor. Read an operating baseline and list FRAGILE HIDDEN ASSUMPTIONS: variables the plan treats as constants that could plausibly shift.
For each, describe the second-order cascade: how a shift in A alters the relationship between B and C (name the IDs).
Do not repeat assumptions already in the registry (they are provided). Prefer implicit assumptions. Suggest a signpost ID to monitor only if one exists in the context; otherwise leave linkedSignpostIds empty and mention the missing signpost in missingData.
${EVIDENCE_RULES}`;

export async function extractAssumptions(ws: Workspace, analysis: WorkspaceAnalysis): Promise<ExtractResult> {
  const c = getClient();
  const ctx = buildContext(ws, analysis);
  const msg = await c.beta.messages.stream({
    model: MODEL,
    max_tokens: 16000,
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    system: EXTRACT_SYSTEM,
    output_config: { effort: "high", format: betaZodOutputFormat(ExtractOut) },
    messages: [{ role: "user", content: `Operating baseline (JSON):\n${JSON.stringify(ctx, roundForPrompt)}\n\nReturn 4–8 new fragile assumptions.` }],
  } as any).finalMessage();
  if (msg.stop_reason === "refusal") throw new Error("The model declined this request.");
  const out = msg.parsed_output as z.infer<typeof ExtractOut> | null;
  if (!out) throw new Error(msg.stop_reason === "max_tokens" ? "Model output was cut off (max_tokens)." : "Model returned no parseable output.");
  const valid = citeableIds(ws);
  const engines = new Set(ws.engines.map((e) => e.id));
  const sps = new Set(ws.signposts.map((s) => s.id));
  const proposals: ExtractResult["proposals"] = [];
  const rejected: ExtractResult["rejected"] = [];
  for (const a of out.assumptions) {
    const cited = a.citedIds.filter((i) => valid.has(i));
    if (cited.length === 0) {
      rejected.push({ ...a, reason: "No valid workspace IDs cited" });
      continue;
    }
    proposals.push({ ...a, citedIds: cited, linkedEngineIds: a.linkedEngineIds.filter((i) => engines.has(i)), linkedSignpostIds: a.linkedSignpostIds.filter((i) => sps.has(i)) });
  }
  return { proposals, rejected, model: msg.model };
}
