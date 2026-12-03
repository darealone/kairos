import { useRef, useState } from "react";
import { DRIVER_LABEL, DRIVERS } from "../../engine/economics";
import { money, quarterLabel } from "../../engine/format";
import type { Workspace } from "../../engine/types";
import { newId, useWs } from "../store";
import { Badge, Btn, Field, NumField, Panel, TextField, TONE_HEX, toneOf, C, MONO } from "../ui";

const LANE = 64;
const COL = 82;
const PADL = 210;
const PADT = 40;

export function PathwaysView() {
  const { ws, analysis, update, lockInSim, setLockInSim } = useWs();
  const pa = analysis.pathways;
  const [sel, setSel] = useState<{ kind: "station" | "pathway"; id: string } | null>(null);
  const [drag, setDrag] = useState<{ id: string; q: number } | null>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const Q = ws.horizonQuarters;
  const W = PADL + Q * COL + 40;
  const H = PADT + ws.pathways.length * LANE + 30;
  const laneY = (pid: string) => PADT + ws.pathways.findIndex((p) => p.id === pid) * LANE + LANE / 2;
  const qx = (q: number) => PADL + q * COL;

  const onMove = (e: React.PointerEvent) => {
    if (!drag || !svgRef.current) return;
    const r = svgRef.current.getBoundingClientRect();
    const x = ((e.clientX - r.left) / r.width) * W;
    setDrag({ ...drag, q: Math.max(0, Math.min(Q - 1, Math.round((x - PADL) / COL))) });
  };
  const onUp = () => {
    if (!drag) return;
    const s = ws.stations.find((x) => x.id === drag.id);
    if (s && s.quarter !== drag.q) update((d) => void (d.stations.find((x) => x.id === drag.id)!.quarter = drag.q));
    setDrag(null);
  };

  return (
    <div className="space-y-4">
      <Panel
        title="03 · Adaptive pathways metro map"
        right={
          <>
            <label className="flex items-center gap-2 text-[11px]">
              <input type="checkbox" checked={lockInSim} onChange={(e) => setLockInSim(e.target.checked)} />
              <span className={lockInSim ? "font-semibold text-locked" : "text-dim"}>Lock-in simulation</span>
            </label>
            <Btn
              onClick={() =>
                update((d) => {
                  d.pathways.push({ id: newId("PW", d.pathways), name: "New pathway", color: C.pink, isPrimary: false, startQuarter: 0, tippingQuarter: null, description: "", switchCost: 0, leadMonths: 6, effects: [], factorExposure: {}, trustScore: 5 });
                })
              }
            >
              + Pathway
            </Btn>
            <Btn
              disabled={ws.pathways.length < 2}
              onClick={() =>
                update((d) => {
                  const from = d.pathways.find((p) => p.isPrimary) ?? d.pathways[0];
                  const to = d.pathways.find((p) => p.id !== from.id)!;
                  d.stations.push({ id: newId("ST", d.stations), fromPathwayId: from.id, toPathwayId: to.id, quarter: 1, activationCondition: "", upfrontBudget: 0, switchingLeadMonths: 6 });
                })
              }
            >
              + Transfer station
            </Btn>
          </>
        }
      >
        <div className="overflow-x-auto">
          <svg ref={svgRef} viewBox={`0 0 ${W} ${H}`} style={{ minWidth: W, width: "100%" }} onPointerMove={onMove} onPointerUp={onUp} onPointerLeave={onUp}>
            {Array.from({ length: Q + 1 }, (_, q) => (
              <g key={q}>
                <line x1={qx(q)} x2={qx(q)} y1={PADT - 14} y2={H - 20} stroke={C.line} />
                {q < Q && (
                  <text x={qx(q) + COL / 2} y={PADT - 20} textAnchor="middle" fontSize={10} fill={C.faint} fontFamily={MONO}>
                    {quarterLabel(ws.asOfPeriod, q)}
                  </text>
                )}
              </g>
            ))}
            {ws.pathways.map((p) => {
              const y = laneY(p.id);
              const tip = pa.tippingQuarter[p.id];
              const end = tip ?? Q;
              const dead = pa.deadEndPathwayIds.includes(p.id);
              const selected = sel?.kind === "pathway" && sel.id === p.id;
              return (
                <g key={p.id} onClick={() => setSel({ kind: "pathway", id: p.id })} className="cursor-pointer">
                  <text x={12} y={y + 4} fontSize={12} fill={selected ? C.ink : C.muted} fontWeight={p.isPrimary ? 600 : 400}>
                    {p.isPrimary ? "● " : ""}
                    {p.name.length > 26 ? p.name.slice(0, 25) + "…" : p.name}
                  </text>
                  <line x1={qx(p.startQuarter)} x2={qx(end)} y1={y} y2={y} stroke={p.color} strokeWidth={selected ? 9 : 7} strokeLinecap="round" opacity={0.95} />
                  {tip === null && <path d={`M${qx(Q) - 2},${y - 7} L${qx(Q) + 10},${y} L${qx(Q) - 2},${y + 7}`} fill={p.color} />}
                  {tip !== null && tip !== undefined && (
                    <g>
                      <line x1={qx(tip)} x2={qx(tip)} y1={y - 15} y2={y + 15} stroke={dead ? C.coral : C.ink} strokeWidth={4} />
                      <text x={qx(tip) + 8} y={y - 10} fontSize={10} fill={dead ? C.coral : C.muted} fontWeight={dead ? 700 : 400}>
                        {dead ? "DEAD END · tipping point" : "tipping point"}
                      </text>
                    </g>
                  )}
                </g>
              );
            })}
            {ws.stations.map((s) => {
              const st = pa.stations[s.id];
              const q = drag?.id === s.id ? drag.q : s.quarter;
              const x = qx(q) + COL / 2;
              const y1 = laneY(s.fromPathwayId);
              const y2 = laneY(s.toPathwayId);
              if (Number.isNaN(y1) || Number.isNaN(y2)) return null;
              const tone = st ? toneOf(st.status) : "dim";
              const color = st?.status === "AVAILABLE" ? C.ink : TONE_HEX[tone];
              const selected = sel?.kind === "station" && sel.id === s.id;
              const toColor = ws.pathways.find((p) => p.id === s.toPathwayId)?.color ?? C.ink;
              return (
                <g
                  key={s.id}
                  className="cursor-grab"
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    setSel({ kind: "station", id: s.id });
                    setDrag({ id: s.id, q: s.quarter });
                  }}
                >
                  <line x1={x} x2={x} y1={y1} y2={y2} stroke={st?.status === "BLOCKED" ? C.blue : toColor} strokeWidth={st?.status === "BLOCKED" ? 2 : 4} strokeDasharray={st?.status === "AVAILABLE" ? undefined : "4 4"} opacity={0.85} />
                  {/* lead-time bar: switch completes at completeQuarter */}
                  {st && <line x1={x} x2={qx(Math.min(Q, st.completeQuarter)) + COL / 2} y1={y2 + 12} y2={y2 + 12} stroke={toColor} strokeWidth={2} opacity={0.5} />}
                  <rect x={x - 11} y={Math.min(y1, y2) - 11} width={22} height={Math.abs(y2 - y1) + 22} rx={11} fill={C.panel} stroke={color} strokeWidth={selected ? 3 : 2} />
                  <text x={x} y={(y1 + y2) / 2 + 4} textAnchor="middle" fontSize={st?.status === "BLOCKED" ? 12 : 9} fill={color} fontFamily={MONO}>
                    {st?.status === "BLOCKED" ? "🔒" : st?.status === "TOO_LATE" ? "!" : ""}
                  </text>
                  <text x={x} y={Math.max(y1, y2) + 26} textAnchor="middle" fontSize={9} fill={color} fontFamily={MONO}>
                    {s.id}
                  </text>
                </g>
              );
            })}
          </svg>
        </div>
        <div className="mt-2 flex flex-wrap gap-4 text-[11px] text-dim">
          <span>
            <Badge tone="nominal">AVAILABLE</Badge> transfer feasible
          </span>
          <span>
            <Badge tone="locked">BLOCKED</Badge> active lock-in (simulation on)
          </span>
          <span>
            <Badge tone="warn">TOO LATE</Badge> switch completes after the line tips
          </span>
          <span>│ tipping point (sell-by date) · drag stations to re-time · thin bar = switching lead time</span>
        </div>
      </Panel>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        {sel?.kind === "station" ? <StationEditor id={sel.id} onDelete={() => setSel(null)} /> : sel?.kind === "pathway" ? <PathwayEditor id={sel.id} onDelete={() => setSel(null)} /> : (
          <Panel title="Selection">
            <div className="text-[12px] text-faint">Click a pathway line or a transfer station to inspect activation conditions, budget and lead time.</div>
          </Panel>
        )}
        <Panel title={`Route enumeration (${pa.routes.length}) ${lockInSim ? "· lock-in simulation" : ""}`}>
          <table className="grid">
            <thead>
              <tr>
                <th>Route</th>
                <th className="text-right">Budget</th>
                <th>Outcome</th>
              </tr>
            </thead>
            <tbody>
              {pa.routes.map((r, i) => (
                <tr key={i}>
                  <td>
                    {r.pathwayIds.map((pid, k) => {
                      const p = ws.pathways.find((x) => x.id === pid)!;
                      return (
                        <span key={pid}>
                          {k > 0 && <span className="num mx-1 text-[11px] text-faint">→{r.stationIds[k - 1]}→</span>}
                          <span style={{ color: p.color }}>{p.name}</span>
                        </span>
                      );
                    })}
                  </td>
                  <td className="num text-right">{money(r.totalBudget, ws.currency)}</td>
                  <td>
                    <Badge>{r.outcome === "DEAD_END" ? "DEAD_END" : "SURVIVES_HORIZON"}</Badge>
                    {r.terminalTippingQuarter !== null && <span className="ml-1 text-[11px] text-faint">tips {quarterLabel(ws.asOfPeriod, r.terminalTippingQuarter)}</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Panel>
      </div>
    </div>
  );
}

function StationEditor({ id, onDelete }: { id: string; onDelete: () => void }) {
  const { ws, analysis, update } = useWs();
  const i = ws.stations.findIndex((s) => s.id === id);
  const s = ws.stations[i];
  if (!s) return null;
  const st = analysis.pathways.stations[s.id];
  const set = (fn: (st: Workspace["stations"][number]) => void) => update((d) => fn(d.stations[i]));
  const blockers = ws.lockIns.filter((l) => l.blocksStationIds.includes(s.id));
  return (
    <Panel title={`Transfer station ${s.id}`} right={<Badge>{st?.status ?? "—"}</Badge>}>
      <div className="grid grid-cols-2 gap-3">
        <Field label="From pathway">
          <select value={s.fromPathwayId} onChange={(e) => set((x) => void (x.fromPathwayId = e.target.value))}>
            {ws.pathways.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </Field>
        <Field label="To pathway">
          <select value={s.toPathwayId} onChange={(e) => set((x) => void (x.toPathwayId = e.target.value))}>
            {ws.pathways.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </Field>
        <Field label={`Decision quarter (${quarterLabel(ws.asOfPeriod, s.quarter)})`}>
          <NumField value={s.quarter} min={0} max={ws.horizonQuarters - 1} onCommit={(v) => set((x) => void (x.quarter = Math.round(v)))} />
        </Field>
        <Field label="Required upfront budget">
          <NumField value={s.upfrontBudget} width={120} min={0} onCommit={(v) => set((x) => void (x.upfrontBudget = v))} />
        </Field>
        <Field label="Switching lead time (months)">
          <NumField value={s.switchingLeadMonths} min={0} onCommit={(v) => set((x) => void (x.switchingLeadMonths = v))} />
        </Field>
        <Field label="Linked trigger rule">
          <select value={s.triggerRuleId ?? ""} onChange={(e) => set((x) => void (x.triggerRuleId = e.target.value || undefined))}>
            <option value="">—</option>
            {ws.triggers.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
        </Field>
        <div className="col-span-2">
          <Field label="Activation condition">
            <TextField value={s.activationCondition} onCommit={(v) => set((x) => void (x.activationCondition = v))} />
          </Field>
        </div>
        <div className="col-span-2 rounded border border-line p-2">
          <div className="mb-1 text-[11px] uppercase tracking-[0.08em] text-faint">Stress-test switch rule (Monte Carlo)</div>
          <div className="flex flex-wrap items-center gap-2 text-[12px]">
            Switch when
            <select value={s.simTrigger?.engineId ?? ""} onChange={(e) => set((x) => void (x.simTrigger = e.target.value ? { engineId: e.target.value, driver: x.simTrigger?.driver ?? "conversionRate", adverseChangePct: x.simTrigger?.adverseChangePct ?? 0.15 } : undefined))}>
              <option value="">(at decision quarter)</option>
              {ws.engines.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.name}
                </option>
              ))}
            </select>
            {s.simTrigger && (
              <>
                <select value={s.simTrigger.driver} onChange={(e) => set((x) => void (x.simTrigger!.driver = e.target.value as any))}>
                  {DRIVERS.map((k) => (
                    <option key={k} value={k}>
                      {DRIVER_LABEL[k]}
                    </option>
                  ))}
                </select>
                moves adversely by
                <NumField value={s.simTrigger.adverseChangePct} scale={100} suffix="%" width={50} min={0} onCommit={(v) => set((x) => void (x.simTrigger!.adverseChangePct = v))} />
              </>
            )}
          </div>
        </div>
      </div>
      <div className="mt-3 text-[12px]">
        {blockers.length ? (
          <div className="text-locked">
            Blocked while active by: {blockers.map((b) => b.name).join(", ")}
            {st?.blockedBy.length ? "" : " (currently not blocking — simulation off or neutralized)"}
          </div>
        ) : (
          <div className="text-faint">No lock-ins block this station.</div>
        )}
        {st && <div className="text-dim">Switch completes {quarterLabel(ws.asOfPeriod, st.completeQuarter)}; from-line tips {analysis.pathways.tippingQuarter[s.fromPathwayId] === null ? "beyond horizon" : quarterLabel(ws.asOfPeriod, analysis.pathways.tippingQuarter[s.fromPathwayId]!)}.</div>}
      </div>
      <div className="mt-3">
        <Btn
          kind="danger"
          onClick={() => {
            update((d) => {
              d.stations.splice(i, 1);
              d.lockIns.forEach((l) => (l.blocksStationIds = l.blocksStationIds.filter((x) => x !== id)));
              d.triggers.forEach((t) => t.transferStationId === id && (t.transferStationId = undefined));
            });
            onDelete();
          }}
        >
          Delete station
        </Btn>
      </div>
    </Panel>
  );
}

function PathwayEditor({ id, onDelete }: { id: string; onDelete: () => void }) {
  const { ws, analysis, update } = useWs();
  const i = ws.pathways.findIndex((p) => p.id === id);
  const p = ws.pathways[i];
  if (!p) return null;
  const set = (fn: (x: Workspace["pathways"][number]) => void) => update((d) => fn(d.pathways[i]));
  return (
    <Panel title={`Pathway ${p.id}`} right={p.isPrimary ? <Badge tone="info">ACTIVE / PRIMARY</Badge> : <Btn onClick={() => update((d) => d.pathways.forEach((x) => (x.isPrimary = x.id === id)))}>Switch active pathway (governed)</Btn>}>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Name">
          <TextField value={p.name} onCommit={(v) => set((x) => void (x.name = v))} />
        </Field>
        <Field label="Color">
          <input type="color" value={p.color} onChange={(e) => set((x) => void (x.color = e.target.value))} />
        </Field>
        <Field label="Available from quarter">
          <NumField value={p.startQuarter} min={0} onCommit={(v) => set((x) => void (x.startQuarter = Math.round(v)))} />
        </Field>
        <Field label="Tipping point source">
          <select
            value={p.tippingFromLeadTimeId ?? (p.tippingQuarter === null ? "none" : "manual")}
            onChange={(e) =>
              set((x) => {
                const v = e.target.value;
                x.tippingFromLeadTimeId = v === "none" || v === "manual" ? undefined : v;
                if (v === "none") x.tippingQuarter = null;
                if (v === "manual" && x.tippingQuarter === null) x.tippingQuarter = 4;
              })
            }
          >
            <option value="none">No tipping point in horizon</option>
            <option value="manual">Manual quarter</option>
            {ws.leadTimes.map((l) => (
              <option key={l.id} value={l.id}>
                Derived: {l.id} months-to-ATP
              </option>
            ))}
          </select>
        </Field>
        {!p.tippingFromLeadTimeId && p.tippingQuarter !== null && (
          <Field label="Manual tipping quarter">
            <NumField value={p.tippingQuarter} min={0} onCommit={(v) => set((x) => void (x.tippingQuarter = Math.round(v)))} />
          </Field>
        )}
        <Field label="Computed tipping">
          <span className="num">{analysis.pathways.tippingQuarter[p.id] === null ? "beyond horizon" : quarterLabel(ws.asOfPeriod, analysis.pathways.tippingQuarter[p.id]!)}</span>
        </Field>
        <Field label="Switch cost">
          <NumField value={p.switchCost} width={110} min={0} onCommit={(v) => set((x) => void (x.switchCost = v))} />
        </Field>
        <Field label="Build lead (months)">
          <NumField value={p.leadMonths} min={0} onCommit={(v) => set((x) => void (x.leadMonths = v))} />
        </Field>
        <Field label="Customer trust score (leadership, 0–10)">
          <NumField value={p.trustScore} min={0} max={10} onCommit={(v) => set((x) => void (x.trustScore = v))} />
        </Field>
        <div className="col-span-2">
          <Field label="Description">
            <TextField value={p.description} multiline onCommit={(v) => set((x) => void (x.description = v))} />
          </Field>
        </div>
      </div>
      <div className="mt-3">
        <div className="mb-1 text-[11px] uppercase tracking-[0.08em] text-faint">Simulation effects once active (driver multipliers)</div>
        <table className="grid">
          <tbody>
            {p.effects.map((ef, k) => (
              <tr key={k}>
                <td>
                  <select value={ef.engineId} onChange={(e) => set((x) => void (x.effects[k].engineId = e.target.value))}>
                    {ws.engines.map((e) => (
                      <option key={e.id} value={e.id}>
                        {e.name}
                      </option>
                    ))}
                  </select>
                </td>
                <td>
                  <select value={ef.driver} onChange={(e) => set((x) => void (x.effects[k].driver = e.target.value as any))}>
                    {DRIVERS.map((d) => (
                      <option key={d} value={d}>
                        {DRIVER_LABEL[d]}
                      </option>
                    ))}
                  </select>
                </td>
                <td>
                  ×<NumField value={ef.multiplier} width={60} min={0} onCommit={(v) => set((x) => void (x.effects[k].multiplier = v))} />
                </td>
                <td>
                  <Btn kind="ghost" onClick={() => set((x) => void x.effects.splice(k, 1))}>
                    ✕
                  </Btn>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <Btn onClick={() => ws.engines[0] && set((x) => void x.effects.push({ engineId: ws.engines[0].id, driver: "conversionRate", multiplier: 1.1 }))}>+ Effect</Btn>
        <div className="mt-3 mb-1 text-[11px] uppercase tracking-[0.08em] text-faint">Exposure to uncertainty factors (1 = full shock)</div>
        <div className="flex flex-wrap gap-3">
          {ws.factors.map((f) => (
            <label key={f.id} className="flex items-center gap-1 text-[11px] text-dim">
              {f.name}
              <NumField value={p.factorExposure[f.id] ?? 1} width={45} min={0} max={2} onCommit={(v) => set((x) => void (x.factorExposure[f.id] = v))} />
            </label>
          ))}
        </div>
      </div>
      {!p.isPrimary && (
        <div className="mt-3">
          <Btn
            kind="danger"
            onClick={() => {
              update((d) => {
                d.pathways.splice(i, 1);
                const gone = d.stations.filter((s) => s.fromPathwayId === id || s.toPathwayId === id).map((s) => s.id);
                d.stations = d.stations.filter((s) => !gone.includes(s.id));
                d.lockIns.forEach((l) => (l.blocksStationIds = l.blocksStationIds.filter((x) => !gone.includes(x))));
                d.triggers.forEach((t) => t.transferStationId && gone.includes(t.transferStationId) && (t.transferStationId = undefined));
              });
              onDelete();
            }}
          >
            Delete pathway
          </Btn>
        </div>
      )}
    </Panel>
  );
}
