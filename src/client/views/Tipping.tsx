import { useMemo, useState } from "react";
import { ADVERSE, DRIVER_LABEL, DRIVERS, sensitivityMatrix } from "../../engine/economics";
import { addMonths, money, num, pct, signedPct } from "../../engine/format";
import { LineChart } from "../charts";
import { newId, useWs } from "../store";
import { Badge, Btn, Empty, NumField, Panel, TextField, TONE_HEX, toneOf, C } from "../ui";

function fmtDriver(driver: string, v: number | null | undefined, currency: string) {
  if (v === null || v === undefined) return "—";
  if (driver === "conversionRate" || driver === "grossMargin" || driver === "monthlyChurn") return pct(v, 3);
  if (driver === "topOfFunnel") return num(v, 0);
  return money(v, currency);
}

export function TippingView() {
  const { ws, analysis, update } = useWs();
  const [engineId, setEngineId] = useState(ws.engines[0]?.id ?? "");
  const engine = ws.engines.find((e) => e.id === engineId) ?? ws.engines[0];
  const ea = analysis.engines.find((e) => e.engineId === engine?.id);
  const sens = useMemo(() => (engine ? sensitivityMatrix(engine, ws.floors) : []), [engine, ws.floors]);
  if (!engine || !ea) return <Empty>Add a revenue engine in Baseline first.</Empty>;
  const c = ws.currency;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2">
        {ws.engines.map((e) => {
          const a = analysis.engines.find((x) => x.engineId === e.id)!;
          return (
            <button key={e.id} onClick={() => setEngineId(e.id)} className={`rounded border px-3 py-1.5 text-left text-[12px] ${e.id === engine.id ? "border-info bg-info/10" : "border-line bg-surface hover:border-info/40"}`}>
              <div className="font-medium">{e.name}</div>
              <div className="num text-[11px]" style={{ color: a.viable ? TONE_HEX.nominal : TONE_HEX.breach }}>
                {a.viable ? "VIABLE" : "BREACHED"} · {a.mostFragile ? `${DRIVER_LABEL[a.mostFragile.driver]} ${signedPct(a.mostFragile.changePct)}` : ""}
              </div>
            </button>
          );
        })}
      </div>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
        <Panel title={`Unit economics · ${engine.name}`}>
          <table className="grid">
            <tbody>
              {[
                ["New customers / mo", num(ea.metrics.newCustomers, 1)],
                ["CAC", money(ea.metrics.cac, c)],
                ["Gross profit / customer / mo", money(ea.metrics.monthlyGpPerCustomer, c)],
                ["Expected lifetime (capped)", `${num(ea.metrics.expectedLifetimeMonths)} mo`],
                ["LTV (gross profit)", money(ea.metrics.ltv, c)],
                ["Cohort value created / mo", money(ea.metrics.cohortContribution, c)],
                ["Current contribution / mo", money(ea.metrics.currentMonthlyContribution, c)],
              ].map(([k, v]) => (
                <tr key={k}>
                  <td className="text-dim">{k}</td>
                  <td className="num text-right">{v}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="mt-3 space-y-1">
            {ea.checks.map((ch) => (
              <div key={ch.rule} className="flex items-center justify-between text-[12px]">
                <span>{ch.label}</span>
                <span className="num flex items-center gap-2">
                  {ch.rule === "contributionMargin" ? pct(ch.value) : num(ch.value, 2)}
                  <Badge tone={ch.pass ? "nominal" : "breach"}>{ch.pass ? "PASS" : "FAIL"}</Badge>
                </span>
              </div>
            ))}
          </div>
        </Panel>

        <Panel title="Adaptation tipping points (single-driver, others held)" className="xl:col-span-2">
          <table className="grid">
            <thead>
              <tr>
                <th>Driver</th>
                <th className="text-right">Current</th>
                <th className="text-right">Tipping point</th>
                <th className="text-right">Adverse move</th>
                <th>Binding floor</th>
                <th>Headroom</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {ea.tippingPoints.map((t) => {
                const room = t.changePct === null ? 1 : Math.min(1, Math.abs(t.changePct));
                const tone = t.status === "BREACHED" ? "breach" : room < 0.15 ? "breach" : room < 0.3 ? "warn" : "nominal";
                return (
                  <tr key={t.driver}>
                    <td>
                      {DRIVER_LABEL[t.driver]} <span className="text-faint">{ADVERSE[t.driver] === "down" ? "↓" : "↑"}</span>
                    </td>
                    <td className="num text-right">{fmtDriver(t.driver, t.current, c)}</td>
                    <td className="num text-right">{fmtDriver(t.driver, t.threshold, c)}</td>
                    <td className="num text-right" style={{ color: TONE_HEX[tone] }}>
                      {t.status === "OK" ? signedPct(t.changePct) : t.status === "BREACHED" ? "0%" : "—"}
                    </td>
                    <td className="text-dim">{t.bindingRule ?? "—"}</td>
                    <td className="w-[140px]">
                      <div className="h-1.5 rounded bg-surface-2">
                        <div className="h-1.5 rounded" style={{ width: `${(t.status === "BREACHED" ? 0 : room) * 100}%`, background: TONE_HEX[tone] }} />
                      </div>
                    </td>
                    <td>
                      <Badge tone={t.status === "OK" ? tone : toneOf(t.status)}>{t.status === "OK" ? "OK" : t.status.replaceAll("_", " ")}</Badge>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </Panel>
      </div>

      <LeadTimePanel />

      <Panel title={`Sensitivity matrix · ${engine.name} — which single variable breaks the engine fastest`}>
        <table className="grid">
          <thead>
            <tr>
              <th>Rank</th>
              <th>Driver</th>
              <th className="text-right">ATP move</th>
              {[10, 25, 50].map((s) => (
                <th key={s} className="text-center">
                  −/+{s}% adverse
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {sens.map((r, i) => (
              <tr key={r.driver}>
                <td className="num text-faint">{i + 1}</td>
                <td>{DRIVER_LABEL[r.driver]}</td>
                <td className="num text-right">{r.atpStatus === "OK" ? signedPct(r.atpChangePct) : r.atpStatus === "BREACHED" ? "BREACHED" : "none in range"}</td>
                {r.cells.map((cell) => (
                  <td key={cell.shock} className="text-center">
                    <div className={`num inline-block min-w-[150px] rounded px-2 py-0.5 text-[11px] ${cell.viable ? "bg-nominal/10 text-nominal" : "bg-breach/15 text-breach"}`}>
                      {cell.viable ? "viable" : "BREAKS"} · LTV:CAC {num(cell.ltvToCac, 1)} · {num(cell.paybackMonths, 1)}mo
                    </div>
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </Panel>
    </div>
  );
}

function LeadTimePanel() {
  const { ws, analysis, update } = useWs();
  const [sel, setSel] = useState(ws.leadTimes[0]?.id ?? "");
  const r = analysis.leadTimes.find((l) => l.configId === sel) ?? analysis.leadTimes[0];
  const cfgIdx = ws.leadTimes.findIndex((l) => l.id === r?.configId);
  const cfg = ws.leadTimes[cfgIdx];
  return (
    <Panel
      title="Build lead time & point of no return"
      right={
        <Btn
          onClick={() =>
            update((d) => {
              if (!d.engines[0]) return;
              d.leadTimes.push({ id: newId("LT", d.leadTimes), engineId: d.engines[0].id, driver: "conversionRate", alternativeName: "Alternative channel", buildLeadMonths: 6, simulatedMonthlyDrift: 0.02, warningBufferMonths: 3 });
            })
          }
        >
          + Lead-time scenario
        </Btn>
      }
    >
      {!r || !cfg ? (
        <Empty>No lead-time scenarios. Add one to compute a point of no return.</Empty>
      ) : (
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-[360px_1fr]">
          <div className="space-y-2">
            <div className="flex flex-wrap gap-1">
              {analysis.leadTimes.map((l) => (
                <button key={l.configId} onClick={() => setSel(l.configId)} className={`rounded border px-2 py-1 text-[11px] ${l.configId === r.configId ? "border-info bg-info/10" : "border-line"}`}>
                  <span className="num">{l.configId}</span> <Badge>{l.status}</Badge>
                </button>
              ))}
            </div>
            <table className="grid">
              <tbody>
                <tr>
                  <td className="text-dim">Alternative being built</td>
                  <td>
                    <TextField value={cfg.alternativeName} width={170} onCommit={(v) => update((d) => void (d.leadTimes[cfgIdx].alternativeName = v))} />
                  </td>
                </tr>
                <tr>
                  <td className="text-dim">Engine</td>
                  <td>
                    <select value={cfg.engineId} onChange={(e) => update((d) => void (d.leadTimes[cfgIdx].engineId = e.target.value))}>
                      {ws.engines.map((e) => (
                        <option key={e.id} value={e.id}>
                          {e.name}
                        </option>
                      ))}
                    </select>
                  </td>
                </tr>
                <tr>
                  <td className="text-dim">Decaying driver</td>
                  <td>
                    <select value={cfg.driver} onChange={(e) => update((d) => void (d.leadTimes[cfgIdx].driver = e.target.value as any))}>
                      {DRIVERS.map((k) => (
                        <option key={k} value={k}>
                          {DRIVER_LABEL[k]}
                        </option>
                      ))}
                    </select>
                  </td>
                </tr>
                <tr>
                  <td className="text-dim">Build & validate lead time</td>
                  <td>
                    <NumField value={cfg.buildLeadMonths} min={0} suffix="months" width={60} onCommit={(v) => update((d) => void (d.leadTimes[cfgIdx].buildLeadMonths = v))} />
                  </td>
                </tr>
                <tr>
                  <td className="text-dim">Drift source</td>
                  <td>
                    <select value={cfg.driftSignpostId ?? ""} onChange={(e) => update((d) => void (d.leadTimes[cfgIdx].driftSignpostId = e.target.value || undefined))}>
                      <option value="">Simulated rate</option>
                      {ws.signposts.map((s) => (
                        <option key={s.id} value={s.id}>
                          Signpost trend: {s.name}
                        </option>
                      ))}
                    </select>
                  </td>
                </tr>
                <tr>
                  <td className="text-dim">Simulated adverse drift</td>
                  <td>
                    <NumField value={cfg.simulatedMonthlyDrift} scale={100} suffix="% / mo" width={60} disabled={!!cfg.driftSignpostId} onCommit={(v) => update((d) => void (d.leadTimes[cfgIdx].simulatedMonthlyDrift = v))} />
                  </td>
                </tr>
                <tr>
                  <td className="text-dim">Warning buffer</td>
                  <td>
                    <NumField value={cfg.warningBufferMonths} min={0} suffix="months" width={60} onCommit={(v) => update((d) => void (d.leadTimes[cfgIdx].warningBufferMonths = v))} />
                  </td>
                </tr>
              </tbody>
            </table>
            <div className="grid grid-cols-3 gap-2 pt-1">
              <div className="rounded border border-line p-2">
                <div className="text-[11px] text-faint">EFFECTIVE DRIFT</div>
                <div className="num">{r.drift === null ? "INSUFFICIENT DATA" : `${pct(r.drift, 2)}/mo`}</div>
                <div className="text-[11px] text-faint">{r.driftSource}</div>
              </div>
              <div className="rounded border border-line p-2">
                <div className="text-[11px] text-faint">MONTHS TO ATP</div>
                <div className="num">{num(r.monthsToAtp)}</div>
                <div className="text-[11px] text-faint">{r.monthsToAtp !== null && Number.isFinite(r.monthsToAtp) ? addMonths(ws.asOfPeriod, Math.floor(r.monthsToAtp)) : "—"}</div>
              </div>
              <div className="rounded border p-2" style={{ borderColor: TONE_HEX[toneOf(r.status)] }}>
                <div className="text-[11px] text-faint">POINT OF NO RETURN</div>
                <div className="num" style={{ color: TONE_HEX[toneOf(r.status)] }}>
                  {num(r.pointOfNoReturnMonths)} mo
                </div>
                <div className="text-[11px] text-faint">{r.pointOfNoReturnMonths !== null && Number.isFinite(r.pointOfNoReturnMonths) ? (r.pointOfNoReturnMonths <= 0 ? "PASSED" : `start by ${addMonths(ws.asOfPeriod, Math.floor(r.pointOfNoReturnMonths))}`) : "—"}</div>
              </div>
            </div>
            <Btn kind="ghost" onClick={() => update((d) => void d.leadTimes.splice(cfgIdx, 1))}>
              Delete scenario
            </Btn>
          </div>
          <div>
            <div className="mb-1 text-[11px] text-dim">Runway-vs-lead-time stress curve: headroom to the tipping point under the drift path. The alternative must be live before headroom hits zero.</div>
            <LineChart
              series={[{ name: "Headroom to ATP", color: C.mint, points: r.curve.map((p) => ({ x: p.month, y: p.headroomPct * 100 })) }]}
              yFormat={(v) => `${v.toFixed(0)}%`}
              xFormat={(v) => `M${v}`}
              xLabel="months from now"
              hBands={[{ y: 0, label: "TIPPING POINT", color: C.coral }]}
              markers={[
                ...(r.pointOfNoReturnMonths !== null && Number.isFinite(r.pointOfNoReturnMonths) ? [{ x: Math.max(0, r.pointOfNoReturnMonths), label: `PONR (start build) M${num(r.pointOfNoReturnMonths)}`, color: C.amber }] : []),
                ...(r.monthsToAtp !== null && Number.isFinite(r.monthsToAtp) ? [{ x: r.monthsToAtp, label: `ATP M${num(r.monthsToAtp)}`, color: C.coral }] : []),
              ]}
            />
          </div>
        </div>
      )}
    </Panel>
  );
}
