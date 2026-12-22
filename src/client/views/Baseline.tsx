import { useState } from "react";
import { importEnginesCsv } from "../../engine/csv";
import { DRIVER_LABEL, DRIVERS } from "../../engine/economics";
import { money, num } from "../../engine/format";
import type { Assumption, DriverKey, RevenueEngine } from "../../engine/types";
import { api, ApiError, download, IS_DEMO } from "../api";
import { newId, useWs } from "../store";
import { Badge, Btn, Empty, Field, NumField, Panel, TextField, C } from "../ui";

const ENGINE_COLS: { k: keyof RevenueEngine; label: string; scale?: number; suffix?: string; w?: number }[] = [
  { k: "topOfFunnel", label: "Top of funnel / mo", w: 90 },
  { k: "conversionRate", label: "Conversion", scale: 100, suffix: "%", w: 70 },
  { k: "revenuePerCustomerMonthly", label: "Rev / cust / mo", w: 80 },
  { k: "grossMargin", label: "Gross margin", scale: 100, suffix: "%", w: 55 },
  { k: "monthlyChurn", label: "Churn / mo", scale: 100, suffix: "%", w: 55 },
  { k: "acquisitionSpendMonthly", label: "Acq. spend / mo", w: 85 },
  { k: "fixedOverheadMonthly", label: "Fixed overhead / mo", w: 85 },
  { k: "activeCustomers", label: "Active customers", w: 70 },
  { k: "nrr", label: "NRR", scale: 100, suffix: "%", w: 55 },
];

export function BaselineView() {
  const { ws, analysis, update, toast } = useWs();
  const c = ws.currency;
  const [csvErrors, setCsvErrors] = useState<string[]>([]);

  return (
    <div className="space-y-4">
      <Panel
        title="01 · Revenue engines (operating baseline)"
        right={
          <>
            <label className="cursor-pointer rounded border border-line bg-surface-2 px-2.5 py-1 text-[12px] hover:border-info/60">
              Import CSV
              <input
                type="file"
                accept=".csv,text/csv"
                className="hidden"
                onChange={async (e) => {
                  const f = e.target.files?.[0];
                  if (!f) return;
                  const r = importEnginesCsv(await f.text());
                  setCsvErrors(r.errors);
                  if (r.rows.length)
                    update((d) => {
                      for (const row of r.rows) {
                        const i = d.engines.findIndex((x) => x.id === row.id);
                        if (i >= 0) d.engines[i] = row;
                        else d.engines.push(row);
                      }
                    });
                  toast(`Imported ${r.rows.length} engines, ${r.errors.length} errors`, r.errors.length ? "error" : "info");
                  e.target.value = "";
                }}
              />
            </label>
            <Btn
              onClick={() =>
                update((d) => {
                  d.engines.push({ id: newId("E", d.engines), name: "New engine", model: "subscription", topOfFunnel: 0, conversionRate: 0, revenuePerCustomerMonthly: 0, grossMargin: 0.7, monthlyChurn: 0.02, acquisitionSpendMonthly: 0, fixedOverheadMonthly: 0, activeCustomers: 0, nrr: 1 });
                })
              }
            >
              + Engine
            </Btn>
          </>
        }
      >
        <div className="overflow-x-auto">
          <table className="grid">
            <thead>
              <tr>
                <th>ID</th>
                <th>Engine</th>
                <th>Model</th>
                {ENGINE_COLS.map((col) => (
                  <th key={col.k} className="text-right">
                    {col.label}
                  </th>
                ))}
                <th className="text-right">CAC</th>
                <th className="text-right">Contribution / mo</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {ws.engines.map((e, i) => {
                const a = analysis.engines[i];
                return (
                  <tr key={e.id}>
                    <td className="num text-[11px] text-faint">{e.id}</td>
                    <td>
                      <TextField value={e.name} width={170} onCommit={(v) => update((d) => void (d.engines[i].name = v))} />
                    </td>
                    <td>
                      <select value={e.model} onChange={(ev) => update((d) => void (d.engines[i].model = ev.target.value as any))}>
                        <option value="subscription">subscription</option>
                        <option value="transactional">transactional</option>
                      </select>
                    </td>
                    {ENGINE_COLS.map((col) => (
                      <td key={col.k} className="text-right">
                        <NumField value={e[col.k] as number} scale={col.scale} suffix={col.suffix} width={col.w} min={0} onCommit={(v) => update((d) => void ((d.engines[i] as any)[col.k] = v))} />
                      </td>
                    ))}
                    <td className="num text-right">{money(a?.metrics.cac, c)}</td>
                    <td className="num text-right" style={{ color: (a?.metrics.currentMonthlyContribution ?? 0) < 0 ? C.coral : undefined }}>
                      {money(a?.metrics.currentMonthlyContribution, c)}
                    </td>
                    <td>
                      <Btn kind="ghost" title="Delete engine" onClick={() => confirm(`Delete engine ${e.name}?`) && update((d) => void d.engines.splice(i, 1))}>
                        ✕
                      </Btn>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {csvErrors.length > 0 && <pre className="mt-2 whitespace-pre-wrap text-[11px] text-breach">{csvErrors.join("\n")}</pre>}
        <p className="mt-2 text-[11px] text-faint">
          CSV columns: id,name,model,topOfFunnel,conversionRate,revenuePerCustomerMonthly,grossMargin,monthlyChurn,acquisitionSpendMonthly,fixedOverheadMonthly,activeCustomers,nrr (fractions as decimals).
        </p>
      </Panel>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
        <Panel title="Viability floors (governed · rationale logged)">
          <div className="grid grid-cols-2 gap-3">
            <Field label="Max CAC payback (months)">
              <NumField value={ws.floors.maxPaybackMonths} min={0.1} onCommit={(v) => update((d) => void (d.floors.maxPaybackMonths = v))} />
            </Field>
            <Field label="Min LTV:CAC">
              <NumField value={ws.floors.minLtvToCac} min={0} onCommit={(v) => update((d) => void (d.floors.minLtvToCac = v))} />
            </Field>
            <Field label="Min cohort contribution margin">
              <NumField value={ws.floors.minContributionMargin} scale={100} suffix="%" onCommit={(v) => update((d) => void (d.floors.minContributionMargin = v))} />
            </Field>
            <Field label="LTV horizon cap (months)">
              <NumField value={ws.floors.ltvHorizonMonths} min={1} onCommit={(v) => update((d) => void (d.floors.ltvHorizonMonths = Math.round(v)))} />
            </Field>
          </div>
        </Panel>
        <Panel title="Cost structure & runway">
          <div className="grid grid-cols-2 gap-3">
            <Field label="Cash on hand">
              <NumField value={ws.costs.cashOnHand} width={120} onCommit={(v) => update((d) => void (d.costs.cashOnHand = v))} />
            </Field>
            <Field label="Corporate overhead / mo">
              <NumField value={ws.costs.corporateOverheadMonthly} width={120} min={0} onCommit={(v) => update((d) => void (d.costs.corporateOverheadMonthly = v))} />
            </Field>
            <Field label="EBITDA target / mo">
              <NumField value={ws.costs.ebitdaTargetMonthly} width={120} onCommit={(v) => update((d) => void (d.costs.ebitdaTargetMonthly = v))} />
            </Field>
            <Field label="Min cash floor (governed)">
              <NumField value={ws.costs.minimumCashFloor} width={120} onCommit={(v) => update((d) => void (d.costs.minimumCashFloor = v))} />
            </Field>
          </div>
          <div className="mt-3 text-[12px] text-dim">
            Monthly net: <span className="num text-ink">{money(-analysis.monthlyBurn, c)}</span> · EBITDA gap vs target:{" "}
            <span className="num text-ink">{money(-analysis.monthlyBurn - ws.costs.ebitdaTargetMonthly, c)}</span> · Static runway: <span className="num text-ink">{analysis.runwayMonths === null ? "∞" : `${num(analysis.runwayMonths)} mo`}</span>
          </div>
        </Panel>
        <Panel
          title="Workspace data"
          right={
            <Btn onClick={() => download(`${ws.id}.json`, JSON.stringify(ws, null, 2), "application/json")}>Export JSON</Btn>
          }
        >
          <div className="grid grid-cols-2 gap-3">
            <Field label="Company name">
              <TextField value={ws.name} onCommit={(v) => update((d) => void (d.name = v))} />
            </Field>
            <Field label="As-of period">
              <TextField value={ws.asOfPeriod} onCommit={(v) => /^\d{4}-\d{2}$/.test(v) && update((d) => void (d.asOfPeriod = v))} />
            </Field>
            <Field label="Industry">
              <TextField value={ws.industry} onCommit={(v) => update((d) => void (d.industry = v))} />
            </Field>
            <Field label="Horizon (quarters)">
              <NumField value={ws.horizonQuarters} min={4} max={40} onCommit={(v) => update((d) => void (d.horizonQuarters = Math.round(v)))} />
            </Field>
          </div>
        </Panel>
      </div>

      <BetsPanel />
      <AssumptionsPanel />
    </div>
  );
}

function BetsPanel() {
  const { ws, update } = useWs();
  return (
    <Panel
      title="Strategic bets & capital allocation (12–36 months)"
      right={
        <Btn onClick={() => update((d) => void d.bets.push({ id: newId("B", d.bets), name: "New bet", capital: 0, startMonth: 0, durationMonths: 12, expectedOutcome: "", linkedEngineIds: [] }))}>+ Bet</Btn>
      }
    >
      {ws.bets.length === 0 ? (
        <Empty>No strategic bets recorded.</Empty>
      ) : (
        <table className="grid">
          <thead>
            <tr>
              <th>ID</th>
              <th>Bet</th>
              <th className="text-right">Capital</th>
              <th className="text-right">Start month</th>
              <th className="text-right">Duration</th>
              <th>Expected outcome</th>
              <th>Engines</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {ws.bets.map((b, i) => (
              <tr key={b.id}>
                <td className="num text-[11px] text-faint">{b.id}</td>
                <td>
                  <TextField value={b.name} width={180} onCommit={(v) => update((d) => void (d.bets[i].name = v))} />
                </td>
                <td className="text-right">
                  <NumField value={b.capital} width={100} min={0} onCommit={(v) => update((d) => void (d.bets[i].capital = v))} />
                </td>
                <td className="text-right">
                  <NumField value={b.startMonth} width={50} min={0} onCommit={(v) => update((d) => void (d.bets[i].startMonth = Math.round(v)))} />
                </td>
                <td className="text-right">
                  <NumField value={b.durationMonths} width={50} min={1} suffix="mo" onCommit={(v) => update((d) => void (d.bets[i].durationMonths = Math.round(v)))} />
                </td>
                <td>
                  <TextField value={b.expectedOutcome} width={260} onCommit={(v) => update((d) => void (d.bets[i].expectedOutcome = v))} />
                </td>
                <td>
                  <MultiIdSelect options={ws.engines.map((e) => ({ id: e.id, label: e.name }))} value={b.linkedEngineIds} onChange={(v) => update((d) => void (d.bets[i].linkedEngineIds = v))} />
                </td>
                <td>
                  <Btn kind="ghost" onClick={() => update((d) => void d.bets.splice(i, 1))}>
                    ✕
                  </Btn>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Panel>
  );
}

export function MultiIdSelect({ options, value, onChange }: { options: { id: string; label: string }[]; value: string[]; onChange: (v: string[]) => void }) {
  return (
    <div className="flex min-w-[150px] flex-wrap gap-1">
      {options.map((o) => {
        const on = value.includes(o.id);
        return (
          <button
            key={o.id}
            title={o.label}
            onClick={() => onChange(on ? value.filter((x) => x !== o.id) : [...value, o.id])}
            className={`num rounded border px-1 text-[11px] ${on ? "border-info/60 bg-info/15 text-info" : "border-line text-faint hover:text-dim"}`}
          >
            {o.id}
          </button>
        );
      })}
    </div>
  );
}

function AssumptionsPanel() {
  const { ws, update, llm, refreshEvents, toast } = useWs();
  const [busy, setBusy] = useState(false);
  const [proposals, setProposals] = useState<any[] | null>(null);
  const [rejected, setRejected] = useState<any[]>([]);
  const [filter, setFilter] = useState<"all" | "implicit" | "unverified">("all");
  const rows = ws.assumptions
    .map((a, i) => ({ a, i }))
    .filter(({ a }) => (filter === "implicit" ? a.kind === "implicit" : filter === "unverified" ? !a.verified : true))
    .sort((x, y) => y.a.fragility - x.a.fragility);

  const runExtract = async () => {
    setBusy(true);
    try {
      const r = await api.extract(ws.id);
      setProposals(r.proposals);
      setRejected(r.rejected);
      refreshEvents();
    } catch (e) {
      toast(e instanceof ApiError ? `${e.body?.error}: ${e.body?.message ?? ""}` : String(e), "error");
    } finally {
      setBusy(false);
    }
  };

  const accept = (p: any) => {
    update((d) => {
      const a: Assumption = {
        id: newId("A", d.assumptions),
        statement: p.statement,
        kind: p.kind,
        fragility: Math.min(5, Math.max(1, p.fragility)) as Assumption["fragility"],
        verified: false,
        linkedEngineIds: p.linkedEngineIds,
        linkedDriver: p.linkedDriver !== "none" ? p.linkedDriver : undefined,
        linkedSignpostIds: p.linkedSignpostIds,
        cascade: p.cascade,
        source: "ai",
        evidence: `Cited: ${p.citedIds.join(", ")}`,
      };
      d.assumptions.push(a);
    });
    setProposals((ps) => ps?.filter((x) => x !== p) ?? null);
  };

  return (
    <Panel
      title="Explicit vs. implicit assumptions tracker"
      right={
        <>
          <select value={filter} onChange={(e) => setFilter(e.target.value as any)}>
            <option value="all">All</option>
            <option value="implicit">Implicit only</option>
            <option value="unverified">Unverified only</option>
          </select>
          <Btn kind="primary" disabled={busy || !llm.configured} title={llm.configured ? `Uses ${llm.model}` : "Set ANTHROPIC_API_KEY to enable"} onClick={runExtract}>
            {busy ? "Extracting…" : "AI: extract hidden assumptions"}
          </Btn>
          <Btn
            onClick={() =>
              update((d) => void d.assumptions.push({ id: newId("A", d.assumptions), statement: "New assumption", kind: "implicit", fragility: 3, verified: false, linkedEngineIds: [], linkedSignpostIds: [], source: "operator" }))
            }
          >
            + Assumption
          </Btn>
        </>
      }
    >
      {!llm.configured && <div className="mb-2 text-[11px] text-faint">{IS_DEMO ? "AI extraction is off in this online demo. Run KAIROS locally with an API key to use it." : "AI extraction disabled (LLM_NOT_CONFIGURED). Add ANTHROPIC_API_KEY to .env and restart the API."}</div>}
      {proposals && (
        <div className="mb-3 rounded border border-locked/40 bg-locked/5 p-2">
          <div className="mb-2 text-[11px] font-semibold text-locked">AI PROPOSALS — evidence-bound; review before accepting ({rejected.length} rejected for missing citations)</div>
          {proposals.length === 0 && <div className="text-[12px] text-dim">No new proposals.</div>}
          {proposals.map((p, k) => (
            <div key={k} className="mb-2 flex gap-3 border-b border-line/60 pb-2 text-[12px]">
              <div className="flex-1">
                <div>
                  <Badge tone={p.kind === "implicit" ? "warn" : "info"}>{p.kind}</Badge> <span className="font-medium">{p.statement}</span>
                </div>
                <div className="mt-1 text-dim">Cascade: {p.cascade}</div>
                <div className="num mt-1 text-[11px] text-faint">
                  cites {p.citedIds.join(", ")} · fragility {p.fragility} · {p.status}
                  {p.missingData?.length ? ` · missing: ${p.missingData.join("; ")}` : ""}
                </div>
              </div>
              <div className="flex flex-col gap-1">
                <Btn kind="primary" onClick={() => accept(p)}>
                  Accept
                </Btn>
                <Btn kind="ghost" onClick={() => setProposals((ps) => ps?.filter((x) => x !== p) ?? null)}>
                  Reject
                </Btn>
              </div>
            </div>
          ))}
        </div>
      )}
      <table className="grid">
        <thead>
          <tr>
            <th>ID</th>
            <th>Assumption & second-order cascade</th>
            <th>Kind</th>
            <th>Fragility</th>
            <th>Driver</th>
            <th>Engines</th>
            <th>Signposts</th>
            <th>Verified</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {rows.map(({ a, i }) => (
            <tr key={a.id}>
              <td className="num align-top text-[11px] text-faint">
                {a.id}
                {a.source === "ai" && <div className="text-locked">AI</div>}
              </td>
              <td className="min-w-[360px]">
                <TextField value={a.statement} multiline onCommit={(v) => update((d) => void (d.assumptions[i].statement = v))} />
                <div className="mt-1">
                  <TextField value={a.cascade ?? ""} multiline placeholder="Cascade: how a shift here changes the relationship between other variables…" onCommit={(v) => update((d) => void (d.assumptions[i].cascade = v))} />
                </div>
              </td>
              <td>
                <select value={a.kind} onChange={(e) => update((d) => void (d.assumptions[i].kind = e.target.value as any))}>
                  <option value="explicit">explicit</option>
                  <option value="implicit">implicit</option>
                </select>
              </td>
              <td>
                <div className="flex gap-0.5">
                  {[1, 2, 3, 4, 5].map((f) => (
                    <button
                      key={f}
                      onClick={() => update((d) => void (d.assumptions[i].fragility = f as any))}
                      className={`num h-5 w-5 rounded text-[11px] ${f <= a.fragility ? (a.fragility >= 4 ? "bg-breach/70" : a.fragility === 3 ? "bg-warn/70" : "bg-nominal/60") + " text-bg" : "bg-surface-2 text-faint"}`}
                    >
                      {f}
                    </button>
                  ))}
                </div>
              </td>
              <td>
                <select value={a.linkedDriver ?? ""} onChange={(e) => update((d) => void (d.assumptions[i].linkedDriver = (e.target.value || undefined) as DriverKey | undefined))}>
                  <option value="">—</option>
                  {DRIVERS.map((k) => (
                    <option key={k} value={k}>
                      {DRIVER_LABEL[k]}
                    </option>
                  ))}
                </select>
              </td>
              <td>
                <MultiIdSelect options={ws.engines.map((e) => ({ id: e.id, label: e.name }))} value={a.linkedEngineIds} onChange={(v) => update((d) => void (d.assumptions[i].linkedEngineIds = v))} />
              </td>
              <td>
                <MultiIdSelect options={ws.signposts.map((e) => ({ id: e.id, label: e.name }))} value={a.linkedSignpostIds} onChange={(v) => update((d) => void (d.assumptions[i].linkedSignpostIds = v))} />
              </td>
              <td>
                <input type="checkbox" checked={a.verified} onChange={(e) => update((d) => void (d.assumptions[i].verified = e.target.checked))} />
              </td>
              <td>
                <Btn kind="ghost" onClick={() => update((d) => void d.assumptions.splice(i, 1))}>
                  ✕
                </Btn>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </Panel>
  );
}
