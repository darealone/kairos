import { LOCKIN_WEIGHTS } from "../../engine/lockin";
import { money, num, pct } from "../../engine/format";
import { newId, useWs } from "../store";
import { Badge, Btn, Empty, NumField, Panel, Stat, TextField, C } from "../ui";
import { MultiIdSelect } from "./Baseline";

export function LockInView() {
  const { ws, analysis, update, lockInSim, setLockInSim } = useWs();
  const c = ws.currency;
  const total = analysis.lockIns.reduce((a, l) => a + l.exitCost, 0);
  const liability = analysis.lockIns.reduce((a, l) => a + l.remainingLiability, 0);
  const blocked = Object.values(analysis.pathways.stations).filter((s) => s.status === "BLOCKED");
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Remaining contract liability" value={money(liability, c)} />
        <Stat label="Cost to exit everything now" value={money(total, c)} sub={pct(total / (analysis.annualRevenue || 1)) + " of annual revenue"} />
        <Stat label="High-exposure commitments" value={analysis.lockIns.filter((l) => l.band === "HIGH").length} tone="breach" />
        <Stat label="Stations blocked (simulation)" value={lockInSim ? blocked.length : "off"} tone={lockInSim && blocked.length ? "locked" : undefined} sub={<button className="text-info" onClick={() => setLockInSim(!lockInSim)}>{lockInSim ? "disable" : "enable"} simulation</button>} />
      </div>

      <Panel
        title="04 · Lock-in & switching-cost registry"
        right={
          <Btn onClick={() => update((d) => void d.lockIns.push({ id: newId("LI", d.lockIns), name: "New commitment", kind: "contract", monthlyCost: 0, remainingMonths: 12, earlyExitPenalty: 0, switchingLeadMonths: 3, revenueDependency: 0, blocksStationIds: [] }))}>
            + Commitment
          </Btn>
        }
      >
        {ws.lockIns.length === 0 ? (
          <Empty>No lock-ins recorded.</Empty>
        ) : (
          <div className="overflow-x-auto">
            <table className="grid">
              <thead>
                <tr>
                  <th>ID</th>
                  <th>Commitment</th>
                  <th>Kind</th>
                  <th className="text-right">Monthly cost</th>
                  <th className="text-right">Remaining</th>
                  <th className="text-right">Exit penalty</th>
                  <th className="text-right">Switch lead</th>
                  <th className="text-right">Revenue dep.</th>
                  <th>Blocks stations</th>
                  <th className="text-right">Exit cost</th>
                  <th>Exposure score</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {ws.lockIns.map((l, i) => {
                  const s = analysis.lockIns[i];
                  return (
                    <tr key={l.id}>
                      <td className="num text-[11px] text-faint">{l.id}</td>
                      <td>
                        <TextField value={l.name} width={220} onCommit={(v) => update((d) => void (d.lockIns[i].name = v))} />
                      </td>
                      <td>
                        <select value={l.kind} onChange={(e) => update((d) => void (d.lockIns[i].kind = e.target.value as any))}>
                          <option value="contract">contract</option>
                          <option value="infrastructure">infrastructure</option>
                          <option value="tech_dependency">tech dependency</option>
                          <option value="skill_concentration">skill concentration</option>
                        </select>
                      </td>
                      <td className="text-right">
                        <NumField value={l.monthlyCost} width={80} min={0} onCommit={(v) => update((d) => void (d.lockIns[i].monthlyCost = v))} />
                      </td>
                      <td className="text-right">
                        <NumField value={l.remainingMonths} width={45} min={0} suffix="mo" onCommit={(v) => update((d) => void (d.lockIns[i].remainingMonths = v))} />
                      </td>
                      <td className="text-right">
                        <NumField value={l.earlyExitPenalty} width={85} min={0} onCommit={(v) => update((d) => void (d.lockIns[i].earlyExitPenalty = v))} />
                      </td>
                      <td className="text-right">
                        <NumField value={l.switchingLeadMonths} width={40} min={0} suffix="mo" onCommit={(v) => update((d) => void (d.lockIns[i].switchingLeadMonths = v))} />
                      </td>
                      <td className="text-right">
                        <NumField value={l.revenueDependency} width={45} scale={100} suffix="%" min={0} max={1} onCommit={(v) => update((d) => void (d.lockIns[i].revenueDependency = v))} />
                      </td>
                      <td>
                        <MultiIdSelect options={ws.stations.map((st) => ({ id: st.id, label: st.activationCondition }))} value={l.blocksStationIds} onChange={(v) => update((d) => void (d.lockIns[i].blocksStationIds = v))} />
                      </td>
                      <td className="num text-right">{money(s.exitCost, c)}</td>
                      <td className="w-[170px]">
                        <div className="flex items-center gap-2">
                          <div className="h-1.5 flex-1 rounded bg-surface-2">
                            <div className="h-1.5 rounded" style={{ width: `${s.score}%`, background: s.band === "HIGH" ? C.coral : s.band === "MODERATE" ? C.amber : C.mint }} />
                          </div>
                          <span className="num w-[24px] text-right">{num(s.score, 0)}</span>
                          <Badge>{s.band}</Badge>
                        </div>
                        {s.neutralized && <div className="text-[11px] text-nominal">neutralized by option-reopening action</div>}
                      </td>
                      <td>
                        <Btn kind="ghost" onClick={() => update((d) => void d.lockIns.splice(i, 1))}>
                          ✕
                        </Btn>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        <div className="mt-2 text-[11px] text-faint">
          Score = 100 × ({LOCKIN_WEIGHTS.liability}·exit cost ÷ 10% annual revenue + {LOCKIN_WEIGHTS.leadTime}·switch lead ÷ 12mo + {LOCKIN_WEIGHTS.dependency}·revenue dependency + {LOCKIN_WEIGHTS.duration}·remaining ÷ 36mo), each clamped 0–1; halved when a completed
          option-reopening action neutralizes it. A lock-in blocks its stations while remaining months exceed the station's decision quarter.
        </div>
      </Panel>

      <Panel
        title="Option-reopening actions"
        right={
          <Btn disabled={!ws.lockIns.length} onClick={() => update((d) => void d.reopeningActions.push({ id: newId("RA", d.reopeningActions), lockInId: d.lockIns[0].id, description: "New action", dueDate: "", owner: "", done: false, unblocksStations: true }))}>
            + Action
          </Btn>
        }
      >
        <table className="grid">
          <thead>
            <tr>
              <th>ID</th>
              <th>Lock-in</th>
              <th>Action</th>
              <th>Due</th>
              <th>Owner</th>
              <th>Unblocks stations</th>
              <th>Done</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {ws.reopeningActions.map((a, i) => {
              const overdue = !a.done && a.dueDate && a.dueDate < new Date().toISOString().slice(0, 10);
              return (
                <tr key={a.id}>
                  <td className="num text-[11px] text-faint">{a.id}</td>
                  <td>
                    <select value={a.lockInId} onChange={(e) => update((d) => void (d.reopeningActions[i].lockInId = e.target.value))}>
                      {ws.lockIns.map((l) => (
                        <option key={l.id} value={l.id}>
                          {l.name}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td>
                    <TextField value={a.description} width={320} onCommit={(v) => update((d) => void (d.reopeningActions[i].description = v))} />
                  </td>
                  <td>
                    <input type="date" value={a.dueDate} onChange={(e) => update((d) => void (d.reopeningActions[i].dueDate = e.target.value))} />
                    {overdue && <Badge tone="breach">OVERDUE</Badge>}
                  </td>
                  <td>
                    <TextField value={a.owner} width={130} onCommit={(v) => update((d) => void (d.reopeningActions[i].owner = v))} />
                  </td>
                  <td>
                    <input type="checkbox" checked={a.unblocksStations} onChange={(e) => update((d) => void (d.reopeningActions[i].unblocksStations = e.target.checked))} />
                  </td>
                  <td>
                    <input type="checkbox" checked={a.done} onChange={(e) => update((d) => void (d.reopeningActions[i].done = e.target.checked))} />
                  </td>
                  <td>
                    <Btn kind="ghost" onClick={() => update((d) => void d.reopeningActions.splice(i, 1))}>
                      ✕
                    </Btn>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </Panel>
    </div>
  );
}
