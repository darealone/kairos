import { useEffect, useMemo, useState } from "react";
import { DRIVER_LABEL, DRIVERS } from "../../engine/economics";
import { money, pct } from "../../engine/format";
import { runStress, type StressResult } from "../../engine/stress";
import type { UncertaintyFactor, ValueWeights } from "../../engine/types";
import { OBJECTIVES, scoreStrategies } from "../../engine/valueshift";
import { Histogram, LineChart } from "../charts";
import { newId, useWs } from "../store";
import { Badge, Btn, Empty, Field, NumField, Panel, TextField, C } from "../ui";

const PALETTE = [C.muted, C.blue, C.mint, C.amber, C.lime, C.pink, C.cream];

export function StressView() {
  const { ws, update, lockInSim } = useWs();
  const [result, setResult] = useState<StressResult | null>(null);
  const [running, setRunning] = useState(false);
  const [respect, setRespect] = useState(lockInSim);
  const [ms, setMs] = useState(0);
  const [weights, setWeights] = useState<ValueWeights>(ws.valueWeights);
  useEffect(() => setWeights(ws.valueWeights), [ws.valueWeights]);

  const run = () => {
    setRunning(true);
    setTimeout(() => {
      const t0 = performance.now();
      setResult(runStress(ws, { respectLockIns: respect }));
      setMs(performance.now() - t0);
      setRunning(false);
    }, 20);
  };
  useEffect(run, []); // initial run with persisted seed

  const colorOf = (i: number) => {
    const s = result?.strategies[i];
    return s ? ws.pathways.find((p) => p.id === s.finalPathwayId)?.color ?? PALETTE[i % PALETTE.length] : PALETTE[0];
  };
  const official = useMemo(() => (result ? scoreStrategies(ws, result, ws.valueWeights) : []), [result, ws]);
  const whatIf = useMemo(() => (result ? scoreStrategies(ws, result, weights) : []), [result, ws, weights]);
  const dirty = JSON.stringify(weights) !== JSON.stringify(ws.valueWeights);
  const c = ws.currency;

  return (
    <div className="space-y-4">
      <Panel
        title="06 · Deep-uncertainty Monte Carlo stress engine"
        right={
          <>
            <label className="flex items-center gap-1 text-[11px] text-dim">
              <input type="checkbox" checked={respect} onChange={(e) => setRespect(e.target.checked)} />
              apply lock-ins (exit penalties / skill delays)
            </label>
            <Btn kind="primary" onClick={run} disabled={running}>
              {running ? "Running…" : "Run simulations"}
            </Btn>
          </>
        }
      >
        <div className="flex flex-wrap items-end gap-4">
          <Field label="Simulations">
            <NumField value={ws.stress.simulations} min={100} max={20000} onCommit={(v) => update((d) => void (d.stress.simulations = Math.round(v)))} />
          </Field>
          <Field label="Horizon (months)">
            <NumField value={ws.stress.horizonMonths} min={6} max={120} onCommit={(v) => update((d) => void (d.stress.horizonMonths = Math.round(v)))} />
          </Field>
          <Field label="Seed (reproducible board audits)">
            <NumField value={ws.stress.seed} width={110} onCommit={(v) => update((d) => void (d.stress.seed = Math.round(v)))} />
          </Field>
          <Btn kind="ghost" onClick={() => update((d) => void (d.stress.seed = Math.floor(Math.random() * 1e9)))}>
            new seed
          </Btn>
          {result && (
            <span className="num text-[11px] text-faint">
              {result.simulations} runs × {result.strategies.length} strategies × {result.horizonMonths} mo · seed {result.seed} · {ms.toFixed(0)} ms
              {result.correlationShrink < 1 && ` · correlations shrunk ×${result.correlationShrink.toFixed(2)} to stay positive-definite`}
            </span>
          )}
        </div>
        {result?.insufficientData.length ? (
          <div className="mt-3 rounded border border-warn/40 p-2 text-[12px] text-warn">INSUFFICIENT_DATA: {result.insufficientData.join("; ")}</div>
        ) : null}
        {result && result.strategies.length > 0 && (
          <>
            <table className="grid mt-3">
              <thead>
                <tr>
                  <th>Strategy</th>
                  <th className="text-right">Survival P</th>
                  <th className="text-right">Failure rate</th>
                  <th className="text-right">Median fail month</th>
                  <th className="text-right">Cash trough P5</th>
                  <th className="text-right">P50</th>
                  <th className="text-right">P95</th>
                  <th className="text-right">Median end cash</th>
                  <th className="text-right">Yr-1 EBITDA (mean)</th>
                  <th className="text-right">Switch rate</th>
                </tr>
              </thead>
              <tbody>
                {result.strategies.map((s, i) => (
                  <tr key={s.strategyId}>
                    <td>
                      <span className="mr-2 inline-block h-2 w-2 rounded-full" style={{ background: colorOf(i) }} />
                      {s.label}
                    </td>
                    <td className="num text-right" style={{ color: s.survivalProbability < 0.9 ? C.coral : s.survivalProbability < 0.97 ? C.amber : C.mint }}>
                      {pct(s.survivalProbability)}
                    </td>
                    <td className="num text-right">{pct(s.failureRate)}</td>
                    <td className="num text-right">{s.medianFailureMonth === null ? "—" : `M${s.medianFailureMonth.toFixed(0)}`}</td>
                    <td className="num text-right">{money(s.cashTrough.p5, c)}</td>
                    <td className="num text-right">{money(s.cashTrough.p50, c)}</td>
                    <td className="num text-right">{money(s.cashTrough.p95, c)}</td>
                    <td className="num text-right">{money(s.medianEndingCash, c)}</td>
                    <td className="num text-right">{money(s.meanYear1Ebitda, c)}</td>
                    <td className="num text-right">{pct(s.switchRate, 0)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="mt-4 grid grid-cols-1 gap-4 xl:grid-cols-2">
              <div>
                <div className="mb-1 text-[11px] text-dim">Cash-trough distribution (lowest cash reached per run)</div>
                <Histogram edges={result.histogramEdges} format={(v) => money(v, c)} series={result.strategies.map((s, i) => ({ name: s.label, color: colorOf(i), counts: s.troughHistogram }))} />
              </div>
              <div>
                <div className="mb-1 text-[11px] text-dim">Median cash path by strategy</div>
                <LineChart
                  height={200}
                  series={result.strategies.map((s, i) => ({ name: s.label.replace("Adaptive → ", "→ "), color: colorOf(i), points: s.medianCashPath.map((y, x) => ({ x, y })) }))}
                  yFormat={(v) => money(v, c)}
                  xFormat={(v) => `M${v}`}
                  hBands={[{ y: ws.costs.minimumCashFloor, label: "cash floor", color: C.coral }]}
                />
              </div>
            </div>
          </>
        )}
      </Panel>

      <Panel title="Value-shift simulator — same market, different leadership values">
        {!result ? (
          <Empty>Run the stress test first.</Empty>
        ) : (
          <div className="grid grid-cols-1 gap-5 xl:grid-cols-[340px_1fr]">
            <div className="space-y-3">
              {OBJECTIVES.map((o) => (
                <div key={o.key}>
                  <div className="flex justify-between text-[12px]">
                    <span>{o.label}</span>
                    <span className="num text-dim">
                      {weights[o.key].toFixed(2)}
                      {weights[o.key] !== ws.valueWeights[o.key] && <span className="text-warn"> (official {ws.valueWeights[o.key].toFixed(2)})</span>}
                    </span>
                  </div>
                  <input type="range" min={0} max={1} step={0.05} value={weights[o.key]} className="w-full" onChange={(e) => setWeights({ ...weights, [o.key]: Number(e.target.value) })} />
                </div>
              ))}
              <div className="flex gap-2">
                <Btn kind="primary" disabled={!dirty} onClick={() => update((d) => void (d.valueWeights = weights))}>
                  Commit as official weights (governed)
                </Btn>
                <Btn kind="ghost" disabled={!dirty} onClick={() => setWeights(ws.valueWeights)}>
                  Revert
                </Btn>
              </div>
              <p className="text-[11px] text-faint">
                Each objective is min–max normalized across strategies; score = Σ wᵢ·normᵢ / Σ wᵢ. Customer trust uses leadership's 0–10 score for each pathway (Pathways view). Weights belong to humans; committing logs a rationale.
              </p>
            </div>
            <div>
              <table className="grid">
                <thead>
                  <tr>
                    <th>What-if rank</th>
                    <th>Strategy</th>
                    {OBJECTIVES.map((o) => (
                      <th key={o.key} className="text-right">
                        {o.label}
                      </th>
                    ))}
                    <th className="text-right">Score</th>
                    <th>Official rank</th>
                  </tr>
                </thead>
                <tbody>
                  {whatIf.map((s) => {
                    const off = official.find((x) => x.strategyId === s.strategyId)!;
                    const moved = off.rank - s.rank;
                    return (
                      <tr key={s.strategyId} className={s.rank === 1 ? "bg-info/5" : ""}>
                        <td className="num">{s.rank === 1 ? <Badge tone="info">#1 RECOMMENDED</Badge> : `#${s.rank}`}</td>
                        <td>{s.label}</td>
                        <td className="num text-right">{money(s.raw.shortTermEbitda, c)}</td>
                        <td className="num text-right">{pct(s.raw.survivability)}</td>
                        <td className="num text-right">{s.raw.customerTrust.toFixed(1)}</td>
                        <td className="num text-right">{pct(s.raw.cashPreservation)}</td>
                        <td className="num text-right">
                          <div className="flex items-center justify-end gap-2">
                            <div className="h-1.5 w-[80px] rounded bg-surface-2">
                              <div className="h-1.5 rounded bg-info" style={{ width: `${s.score * 100}%` }} />
                            </div>
                            {s.score.toFixed(3)}
                          </div>
                        </td>
                        <td className="num">
                          #{off.rank} {moved !== 0 && <span style={{ color: moved > 0 ? C.mint : C.coral }}>{moved > 0 ? `▲${moved}` : `▼${-moved}`}</span>}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </Panel>

      <FactorsPanel />
    </div>
  );
}

function FactorsPanel() {
  const { ws, update } = useWs();
  const corrKey = (a: string, b: string) => (ws.stress.correlations[`${a}|${b}`] !== undefined ? `${a}|${b}` : `${b}|${a}`);
  return (
    <Panel
      title="Deep-uncertainty ranges & correlated shocks"
      right={
        <Btn
          onClick={() =>
            update((d) => void d.factors.push({ id: newId("F", d.factors), name: "New factor", target: { kind: "driver", driver: "topOfFunnel", engineIds: d.engines.map((e) => e.id) }, distribution: { kind: "triangular", min: -0.2, mode: 0, max: 0.1 } }))
          }
        >
          + Factor
        </Btn>
      }
    >
      <table className="grid">
        <thead>
          <tr>
            <th>ID</th>
            <th>Factor</th>
            <th>Shocks</th>
            <th>Engines</th>
            <th>Distribution</th>
            <th className="text-right">Min / yr</th>
            <th className="text-right">Mode</th>
            <th className="text-right">Max</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {ws.factors.map((f, i) => (
            <tr key={f.id}>
              <td className="num text-[11px] text-faint">{f.id}</td>
              <td>
                <TextField value={f.name} width={240} onCommit={(v) => update((d) => void (d.factors[i].name = v))} />
              </td>
              <td>
                <select
                  value={f.target.kind === "driver" ? f.target.driver : "corporateOverhead"}
                  onChange={(e) =>
                    update((d) => {
                      const v = e.target.value;
                      d.factors[i].target = v === "corporateOverhead" ? { kind: "corporateOverhead" } : { kind: "driver", driver: v as any, engineIds: f.target.kind === "driver" ? f.target.engineIds : d.engines.map((x) => x.id) };
                    })
                  }
                >
                  {DRIVERS.map((k) => (
                    <option key={k} value={k}>
                      {DRIVER_LABEL[k]}
                    </option>
                  ))}
                  <option value="corporateOverhead">Corporate overhead</option>
                </select>
              </td>
              <td>
                {f.target.kind === "driver" ? (
                  <div className="flex flex-wrap gap-1">
                    {ws.engines.map((e) => {
                      const tgt = f.target as Extract<UncertaintyFactor["target"], { kind: "driver" }>;
                      const on = tgt.engineIds.includes(e.id);
                      return (
                        <button
                          key={e.id}
                          className={`num rounded border px-1 text-[11px] ${on ? "border-info/60 bg-info/15 text-info" : "border-line text-faint"}`}
                          onClick={() => update((d) => void ((d.factors[i].target as any).engineIds = on ? tgt.engineIds.filter((x) => x !== e.id) : [...tgt.engineIds, e.id]))}
                        >
                          {e.id}
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <span className="text-faint">company</span>
                )}
              </td>
              <td>
                <select value={f.distribution.kind} onChange={(e) => update((d) => void (d.factors[i].distribution.kind = e.target.value as any))}>
                  <option value="triangular">triangular</option>
                  <option value="uniform">uniform</option>
                  <option value="normal">normal (σ = range/6)</option>
                </select>
              </td>
              {(["min", "mode", "max"] as const).map((k) => (
                <td key={k} className="text-right">
                  <NumField
                    value={f.distribution[k]}
                    scale={100}
                    suffix="%"
                    width={55}
                    onCommit={(v) =>
                      update((d) => {
                        const dist = d.factors[i].distribution;
                        dist[k] = v;
                        dist.mode = Math.min(Math.max(dist.mode, dist.min), dist.max);
                        if (dist.min > dist.max) [dist.min, dist.max] = [dist.max, dist.min];
                      })
                    }
                  />
                </td>
              ))}
              <td>
                <Btn
                  kind="ghost"
                  onClick={() =>
                    update((d) => {
                      d.factors.splice(i, 1);
                      for (const k of Object.keys(d.stress.correlations)) if (k.split("|").includes(f.id)) delete d.stress.correlations[k];
                    })
                  }
                >
                  ✕
                </Btn>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="mt-1 text-[11px] text-faint">Ranges are annual relative changes, compounded monthly. Shocks are drawn once per run via a Gaussian copula and persist across the horizon.</p>
      {ws.factors.length > 1 && (
        <div className="mt-3">
          <div className="mb-1 text-[11px] uppercase tracking-[0.08em] text-faint">Correlation matrix (simultaneous shocks)</div>
          <table className="grid" style={{ width: "auto" }}>
            <thead>
              <tr>
                <th />
                {ws.factors.map((f) => (
                  <th key={f.id} className="num">
                    {f.id}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {ws.factors.map((a, i) => (
                <tr key={a.id}>
                  <td className="num text-[11px] text-dim">{a.id}</td>
                  {ws.factors.map((b, j) => (
                    <td key={b.id}>
                      {i === j ? (
                        <span className="num text-faint">1</span>
                      ) : j < i ? (
                        <span className="num text-faint">{(ws.stress.correlations[corrKey(a.id, b.id)] ?? 0).toFixed(2)}</span>
                      ) : (
                        <NumField value={ws.stress.correlations[corrKey(a.id, b.id)] ?? 0} width={50} min={-0.99} max={0.99} onCommit={(v) => update((d) => void (d.stress.correlations[corrKey(a.id, b.id)] = v))} />
                      )}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Panel>
  );
}
