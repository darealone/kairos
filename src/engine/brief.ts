// Executive Decision Brief — deterministic Markdown/JSON from computed state. No LLM involved.
import type { WorkspaceAnalysis } from "./analyze";
import { DRIVER_LABEL } from "./economics";
import { money, num, pct, quarterLabel, signedPct } from "./format";
import type { StressResult } from "./stress";
import type { LedgerEvent, Workspace } from "./types";
import type { ScoredStrategy } from "./valueshift";

export interface BriefInput {
  ws: Workspace;
  analysis: WorkspaceAnalysis;
  stress?: StressResult | null;
  scores?: ScoredStrategy[] | null;
  events: LedgerEvent[];
  generatedAt: string;
}

export function buildBriefJson(input: BriefInput) {
  const { ws, analysis, stress, scores, events } = input;
  const name = (id: string) =>
    ws.engines.find((x) => x.id === id)?.name ??
    ws.pathways.find((x) => x.id === id)?.name ??
    ws.signposts.find((x) => x.id === id)?.name ??
    ws.lockIns.find((x) => x.id === id)?.name ??
    id;
  const dissent = events.filter((e) => e.type === "dissent.signal");
  const resolutions = events.filter((e) => e.type === "dissent.resolution");
  return {
    workspace: { id: ws.id, name: ws.name, asOf: ws.asOfPeriod, generatedAt: input.generatedAt },
    position: {
      annualRevenue: analysis.annualRevenue,
      cashOnHand: ws.costs.cashOnHand,
      monthlyBurn: analysis.monthlyBurn,
      runwayMonths: analysis.runwayMonths,
    },
    tippingPoints: analysis.engines.map((e) => ({
      engineId: e.engineId,
      engine: name(e.engineId),
      viable: e.viable,
      failingRules: e.checks.filter((c) => !c.pass).map((c) => c.label),
      mostFragileDriver: e.mostFragile ? { driver: e.mostFragile.driver, changePct: e.mostFragile.changePct, status: e.mostFragile.status } : null,
    })),
    leadTimes: analysis.leadTimes.map((l) => ({
      configId: l.configId,
      engine: name(l.engineId),
      driver: l.driver,
      status: l.status,
      monthsToAtp: l.monthsToAtp,
      pointOfNoReturnMonths: l.pointOfNoReturnMonths,
      buildLeadMonths: l.buildLeadMonths,
    })),
    triggers: analysis.triggers.map((t) => {
      const r = ws.triggers.find((x) => x.id === t.ruleId)!;
      return { ruleId: t.ruleId, name: r.name, state: t.state, streak: t.streak, firedAt: t.firedAtPeriod, budget: r.contingencyBudget, owner: r.owner };
    }),
    signposts: analysis.signposts.map((s) => ({ ...s, name: name(s.signpostId) })),
    lockIns: analysis.lockIns.map((l) => ({ ...l, name: name(l.lockInId) })),
    deadEnds: analysis.pathways.deadEndPathwayIds.map(name),
    stress: stress
      ? {
          seed: stress.seed,
          simulations: stress.simulations,
          strategies: stress.strategies.map((s) => ({ id: s.strategyId, label: s.label, survival: s.survivalProbability, troughP5: s.cashTrough.p5, troughP50: s.cashTrough.p50, year1Ebitda: s.meanYear1Ebitda })),
        }
      : null,
    valueRanking: scores?.map((s) => ({ rank: s.rank, strategy: s.label, score: s.score })) ?? null,
    valueWeights: ws.valueWeights,
    dissent: dissent.map((d) => ({
      id: d.id,
      createdAt: d.createdAt,
      actor: d.actor,
      summary: d.payload.summary,
      latestResolution: resolutions.filter((r) => r.payload.signalId === d.id).at(-1)?.payload.status ?? "OPEN",
    })),
  };
}

export function buildBriefMarkdown(input: BriefInput): string {
  const j = buildBriefJson(input);
  const { ws, analysis } = input;
  const c = ws.currency;
  const L: string[] = [];
  L.push(`# Executive Decision Brief — ${ws.name}`);
  L.push(`As of **${ws.asOfPeriod}** · generated ${input.generatedAt} · all figures computed deterministically`);
  L.push("");
  L.push("## 1. Position");
  L.push(`| Annual revenue run-rate | Cash on hand | Monthly net burn | Runway to cash floor |`);
  L.push(`|---|---|---|---|`);
  L.push(
    `| ${money(j.position.annualRevenue, c)} | ${money(j.position.cashOnHand, c)} | ${money(j.position.monthlyBurn, c)} | ${j.position.runwayMonths === null ? "Cash-generative" : `${num(j.position.runwayMonths)} mo`} |`,
  );
  L.push("");
  L.push("## 2. Active tipping points");
  L.push("| Engine | Viable | Failing floors | Most fragile driver | Move to ATP |");
  L.push("|---|---|---|---|---|");
  for (const t of j.tippingPoints)
    L.push(
      `| ${t.engine} | ${t.viable ? "yes" : "**NO**"} | ${t.failingRules.join("; ") || "—"} | ${t.mostFragileDriver ? DRIVER_LABEL[t.mostFragileDriver.driver] : "—"} | ${t.mostFragileDriver ? (t.mostFragileDriver.status === "BREACHED" ? "**BREACHED**" : signedPct(t.mostFragileDriver.changePct)) : "—"} |`,
    );
  L.push("");
  L.push("## 3. Lead time & points of no return");
  L.push("| Engine · driver | Status | Months to ATP | Build lead | PONR in |");
  L.push("|---|---|---|---|---|");
  for (const l of j.leadTimes)
    L.push(`| ${l.engine} · ${DRIVER_LABEL[l.driver]} | ${l.status} | ${num(l.monthsToAtp)} | ${l.buildLeadMonths} mo | ${num(l.pointOfNoReturnMonths)} mo |`);
  L.push("");
  L.push("## 4. Signpost health & pre-committed triggers");
  L.push("| Trigger | State | Streak | Fired at | Contingency budget | Owner |");
  L.push("|---|---|---|---|---|---|");
  for (const t of j.triggers) L.push(`| ${t.name} | ${t.state === "FIRED" ? "**FIRED**" : t.state} | ${t.streak} | ${t.firedAt ?? "—"} | ${money(t.budget, c)} | ${t.owner} |`);
  L.push("");
  L.push("| Signpost | Class | Latest | Trend / mo |");
  L.push("|---|---|---|---|");
  for (const s of j.signposts) {
    const sp = ws.signposts.find((x) => x.id === s.signpostId)!;
    L.push(`| ${s.name} | ${sp.classification} | ${num(s.latest, 3)} ${sp.unit} (${s.latestPeriod ?? "—"}) | ${signedPct(s.monthlyTrend)} |`);
  }
  L.push("");
  L.push("## 5. Lock-in risk");
  L.push("| Commitment | Score | Band | Exit cost | Neutralized |");
  L.push("|---|---|---|---|---|");
  for (const l of [...j.lockIns].sort((a, b) => b.score - a.score)) L.push(`| ${l.name} | ${num(l.score, 0)} | ${l.band} | ${money(l.exitCost, c)} | ${l.neutralized ? "yes" : "no"} |`);
  if (j.deadEnds.length) L.push(`\n**Dead-end pathways (tip with no available exit):** ${j.deadEnds.join(", ")}`);
  L.push("");
  if (j.stress) {
    L.push(`## 6. Deep-uncertainty stress test (seed ${j.stress.seed}, ${j.stress.simulations} runs)`);
    L.push("| Strategy | Survival | Cash trough P5 | Cash trough P50 | Year-1 EBITDA |");
    L.push("|---|---|---|---|---|");
    for (const s of j.stress.strategies) L.push(`| ${s.label} | ${pct(s.survival)} | ${money(s.troughP5, c)} | ${money(s.troughP50, c)} | ${money(s.year1Ebitda, c)} |`);
    L.push("");
  }
  if (j.valueRanking) {
    const w = j.valueWeights;
    L.push("## 7. Recommended pathway under leadership value weights");
    L.push(`Weights — EBITDA ${w.shortTermEbitda} · Survivability ${w.survivability} · Trust ${w.customerTrust} · Cash ${w.cashPreservation}`);
    L.push("");
    for (const r of j.valueRanking) L.push(`${r.rank}. ${r.strategy} — score ${r.score.toFixed(3)}`);
    L.push("");
  }
  const fired = j.triggers.filter((t) => t.state === "FIRED");
  const warn = j.leadTimes.filter((l) => l.status === "LEAD_TIME_WARNING" || l.status === "PAST_PONR" || l.status === "BREACHED");
  L.push("## 8. Decisions required");
  if (!fired.length && !warn.length) L.push("- No triggers fired and no lead-time warnings. Maintain monitoring cadence.");
  for (const f of fired) {
    const rule = ws.triggers.find((r) => r.id === f.ruleId)!;
    const st = ws.stations.find((s) => s.id === rule.transferStationId);
    L.push(
      `- **${f.name}** fired (${f.firedAt}). Pre-committed: release ${money(f.budget, c)}${st ? `, execute transfer to "${ws.pathways.find((p) => p.id === st.toPathwayId)?.name}" (${quarterLabel(ws.asOfPeriod, st.quarter)})` : ""}. Owner: ${f.owner}.`,
    );
  }
  for (const w of warn) L.push(`- ${w.engine} · ${DRIVER_LABEL[w.driver]}: **${w.status}** — PONR in ${num(w.pointOfNoReturnMonths)} months vs ${w.buildLeadMonths}-month build.`);
  L.push("");
  L.push("## 9. Institutional dissent ledger");
  if (!j.dissent.length) L.push("- No signals recorded.");
  for (const d of j.dissent) L.push(`- #${d.id} (${d.createdAt.slice(0, 10)}, ${d.actor}): ${d.summary} — **${d.latestResolution}**`);
  L.push("");
  L.push("---");
  L.push("_Humans own value weights, risk tolerance and pathway switches. All overrides are logged in the audit ledger._");
  void analysis;
  return L.join("\n");
}
