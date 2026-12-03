import { DRIVER_LABEL } from "../../engine/economics";
import { money, num, signedPct } from "../../engine/format";
import { normalizeSeries } from "../../engine/triggers";
import { Sparkline } from "../charts";
import { useWs } from "../store";
import { Badge, Panel, Stat, toneOf, C } from "../ui";

export function OverviewView({ go }: { go: (v: any) => void }) {
  const { ws, analysis, events, lockInSim } = useWs();
  const c = ws.currency;
  const fired = analysis.triggers.filter((t) => t.state === "FIRED");
  const recent = [...events].reverse().slice(0, 12);
  const nonViable = analysis.engines.filter((e) => !e.viable).length;
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-6">
        <Stat label="Revenue run-rate" value={money(analysis.annualRevenue, c)} sub="annualized, active customers" />
        <Stat label="Cash on hand" value={money(ws.costs.cashOnHand, c)} sub={`floor ${money(ws.costs.minimumCashFloor, c)}`} />
        <Stat label="Monthly net burn" value={money(analysis.monthlyBurn, c)} tone={analysis.monthlyBurn > 0 ? "warn" : "nominal"} sub="engines − corporate overhead" />
        <Stat label="Static runway" value={analysis.runwayMonths === null ? "∞" : `${num(analysis.runwayMonths)} mo`} tone={analysis.runwayMonths !== null && analysis.runwayMonths < 18 ? "warn" : "nominal"} sub="to cash floor at current burn" />
        <Stat label="Engines non-viable" value={`${nonViable}/${ws.engines.length}`} tone={nonViable ? "breach" : "nominal"} />
        <Stat label="Triggers fired" value={fired.length} tone={fired.length ? "breach" : "nominal"} sub={`${analysis.triggers.filter((t) => t.state === "ARMED").length} armed`} />
      </div>

      {fired.length > 0 && (
        <div className="rounded-md border border-breach/60 bg-breach/10 p-3">
          <div className="mb-1 text-[11px] font-semibold tracking-[0.1em] text-breach">PRE-COMMITTED TRIGGERS FIRED — EXECUTE, DON'T DEBATE</div>
          {fired.map((f) => {
            const r = ws.triggers.find((x) => x.id === f.ruleId)!;
            return (
              <div key={f.ruleId} className="flex items-center gap-3 text-[12.5px]">
                <Badge tone="breach">FIRED {f.firedAtPeriod}</Badge>
                <span className="font-medium">{r.name}</span>
                <span className="text-dim">
                  → release {money(r.contingencyBudget, c)} · owner {r.owner}
                </span>
                <button className="ml-auto text-info hover:underline" onClick={() => go("signposts")}>
                  open checklist →
                </button>
              </div>
            );
          })}
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <Panel title="Engine viability & most fragile driver" right={<button className="text-[11px] text-info" onClick={() => go("tipping")}>details →</button>}>
          <table className="grid">
            <thead>
              <tr>
                <th>Engine</th>
                <th>Status</th>
                <th className="text-right">Payback</th>
                <th className="text-right">LTV:CAC</th>
                <th>Breaks first on</th>
                <th className="text-right">Move to ATP</th>
              </tr>
            </thead>
            <tbody>
              {analysis.engines.map((e) => {
                const eng = ws.engines.find((x) => x.id === e.engineId)!;
                const mf = e.mostFragile;
                const tight = mf && mf.changePct !== null && Math.abs(mf.changePct) < 0.25;
                return (
                  <tr key={e.engineId}>
                    <td>
                      {eng.name} <span className="num text-[11px] text-faint">{eng.id}</span>
                    </td>
                    <td>{e.viable ? <Badge tone={tight ? "warn" : "nominal"}>{tight ? "THIN" : "VIABLE"}</Badge> : <Badge tone="breach">BREACHED</Badge>}</td>
                    <td className="num text-right">{num(e.metrics.paybackMonths)} mo</td>
                    <td className="num text-right">{num(e.metrics.ltvToCac, 2)}</td>
                    <td className="text-dim">{mf ? DRIVER_LABEL[mf.driver] : "—"}</td>
                    <td className="num text-right" style={{ color: tight ? C.amber : undefined }}>
                      {mf ? (mf.status === "BREACHED" ? "BREACHED" : signedPct(mf.changePct)) : "—"}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </Panel>

        <Panel title="Lead time vs. point of no return">
          <table className="grid">
            <thead>
              <tr>
                <th>Engine · driver</th>
                <th>Alternative</th>
                <th className="text-right">To ATP</th>
                <th className="text-right">Build</th>
                <th className="text-right">PONR</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {analysis.leadTimes.map((l) => {
                const cfg = ws.leadTimes.find((x) => x.id === l.configId)!;
                return (
                  <tr key={l.configId}>
                    <td>
                      {ws.engines.find((e) => e.id === l.engineId)?.name} · <span className="text-dim">{DRIVER_LABEL[l.driver]}</span>
                    </td>
                    <td className="text-dim">{cfg.alternativeName}</td>
                    <td className="num text-right">{num(l.monthsToAtp)} mo</td>
                    <td className="num text-right">{l.buildLeadMonths} mo</td>
                    <td className="num text-right">{num(l.pointOfNoReturnMonths)} mo</td>
                    <td>
                      <Badge>{l.status}</Badge>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </Panel>

        <Panel title="Signpost telemetry" right={<button className="text-[11px] text-info" onClick={() => go("signposts")}>all signposts →</button>}>
          <table className="grid">
            <thead>
              <tr>
                <th>Signpost</th>
                <th>Class</th>
                <th>Trend</th>
                <th className="text-right">Latest</th>
                <th className="text-right">/mo</th>
                <th>Trigger</th>
              </tr>
            </thead>
            <tbody>
              {analysis.signposts.map((s) => {
                const sp = ws.signposts.find((x) => x.id === s.signpostId)!;
                const rule = ws.triggers.find((t) => t.signpostId === sp.id);
                return (
                  <tr key={s.signpostId}>
                    <td>{sp.name}</td>
                    <td>
                      <Badge tone={sp.classification === "leading" ? "info" : "dim"}>{sp.classification}</Badge>
                    </td>
                    <td>
                      <Sparkline values={normalizeSeries(ws.readings, sp.id).map((r) => r.value)} threshold={rule?.threshold} color={sp.classification === "leading" ? C.mint : C.muted} />
                    </td>
                    <td className="num text-right">{num(s.latest, 2)}</td>
                    <td className="num text-right text-dim">{signedPct(s.monthlyTrend)}</td>
                    <td>{s.worstTriggerState ? <Badge>{s.worstTriggerState}</Badge> : <span className="text-faint">—</span>}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </Panel>

        <Panel title="Lock-in exposure & dead ends" right={<button className="text-[11px] text-info" onClick={() => go("lockin")}>auditor →</button>}>
          <table className="grid mb-3">
            <tbody>
              {[...analysis.lockIns]
                .sort((a, b) => b.score - a.score)
                .map((l) => {
                  const li = ws.lockIns.find((x) => x.id === l.lockInId)!;
                  return (
                    <tr key={l.lockInId}>
                      <td>{li.name}</td>
                      <td className="w-[180px]">
                        <div className="h-1.5 w-full rounded bg-surface-2">
                          <div className="h-1.5 rounded" style={{ width: `${l.score}%`, background: l.band === "HIGH" ? C.coral : l.band === "MODERATE" ? C.amber : C.mint }} />
                        </div>
                      </td>
                      <td className="num w-[40px] text-right">{num(l.score, 0)}</td>
                      <td>
                        <Badge>{l.band}</Badge>
                      </td>
                    </tr>
                  );
                })}
            </tbody>
          </table>
          <div className="text-[12px]">
            {lockInSim ? (
              analysis.pathways.deadEndPathwayIds.length ? (
                <span className="text-breach">
                  Dead ends under lock-in: {analysis.pathways.deadEndPathwayIds.map((id) => ws.pathways.find((p) => p.id === id)?.name).join(", ")}
                </span>
              ) : (
                <span className="text-nominal">No dead-end pathways under lock-in.</span>
              )
            ) : (
              <span className="text-dim">Enable LOCK-IN SIMULATION (header) to see which routes are blocked by commitments.</span>
            )}
          </div>
        </Panel>
      </div>

      <Panel title="Ledger — latest events">
        <table className="grid">
          <tbody>
            {recent.map((e) => (
              <tr key={e.id}>
                <td className="num w-[150px] text-[11px] text-faint">{e.createdAt.replace("T", " ").slice(0, 16)}</td>
                <td className="w-[140px]">
                  <Badge tone={e.type === "trigger.fired" ? "breach" : e.type.startsWith("dissent") ? "warn" : e.type.startsWith("ai") ? "locked" : "dim"}>{e.type}</Badge>
                </td>
                <td className="w-[150px] text-dim">{e.actor}</td>
                <td className="truncate">{describeEvent(e)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Panel>
    </div>
  );
}

export function describeEvent(e: { type: string; payload: any }): string {
  const p = e.payload ?? {};
  switch (e.type) {
    case "trigger.fired":
      return `${p.ruleName} fired at ${p.firedAtPeriod} — ${p.condition}`;
    case "trigger.reset":
      return `Rule ${p.ruleId} reset after ${p.resetAfterPeriod}: ${p.rationale}`;
    case "audit.change":
      return `${p.rationale}${p.changes?.length ? ` (${p.changes.length} governed field${p.changes.length > 1 ? "s" : ""})` : ""}`;
    case "checklist.step":
      return `Checklist step ${p.stepId} ${p.done ? "completed" : "reopened"} (fire #${p.fireEventId})`;
    case "dissent.signal":
      return p.summary;
    case "dissent.resolution":
      return `Signal #${p.signalId} → ${p.status}: ${p.rationale}`;
    case "snapshot.created":
      return `Snapshot "${p.label}"`;
    case "pathway.switch":
      return `Active pathway ${p.from} → ${p.to}: ${p.rationale}`;
    case "ingest.readings":
      return `${p.count} readings via ${p.source} (${(p.periods ?? []).join(", ")})`;
    case "ai.redteam":
      return `Red-team run: ${p.critiques?.length ?? 0} cited critiques, ${p.rejected?.length ?? 0} rejected`;
    case "ai.extraction":
      return `Assumption extraction: ${p.proposals?.length ?? 0} proposals`;
    default:
      return JSON.stringify(p).slice(0, 120);
  }
}

export { toneOf };
