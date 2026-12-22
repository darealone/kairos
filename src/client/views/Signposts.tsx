import { useState } from "react";
import { importReadingsCsv, readingsToCsv } from "../../engine/csv";
import { addMonths, money, num, signedPct } from "../../engine/format";
import { normalizeSeries } from "../../engine/triggers";
import type { LedgerEvent } from "../../engine/types";
import { api, ApiError, download, IS_DEMO } from "../api";
import { Sparkline } from "../charts";
import { newId, useWs } from "../store";
import { Badge, Btn, Empty, Field, Modal, NumField, Panel, TextField, C } from "../ui";

export function SignpostsView() {
  return (
    <div className="space-y-4">
      <FiredPanel />
      <TriggersPanel />
      <SignpostRegistry />
      <IngestPanel />
    </div>
  );
}

function SignpostRegistry() {
  const { ws, analysis, update } = useWs();
  const [open, setOpen] = useState<string | null>(null);
  return (
    <Panel
      title="Signpost registry — leading structural signals vs lagging outputs"
      right={<Btn onClick={() => update((d) => void d.signposts.push({ id: newId("SP", d.signposts), name: "New signpost", unit: "", classification: "leading", description: "" }))}>+ Signpost</Btn>}
    >
      <table className="grid">
        <thead>
          <tr>
            <th>ID</th>
            <th>Signpost</th>
            <th>Class</th>
            <th>Unit</th>
            <th>Engine</th>
            <th>Series</th>
            <th className="text-right">Latest</th>
            <th className="text-right">Trend / mo</th>
            <th className="text-right">Readings</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {ws.signposts.map((s, i) => {
            const h = analysis.signposts[i];
            const series = normalizeSeries(ws.readings, s.id);
            return (
              <tr key={s.id}>
                <td className="num text-[11px] text-faint">{s.id}</td>
                <td>
                  <TextField value={s.name} width={220} onCommit={(v) => update((d) => void (d.signposts[i].name = v))} />
                  <div className="mt-0.5 max-w-[340px] text-[11px] text-faint">{s.description}</div>
                </td>
                <td>
                  <select value={s.classification} onChange={(e) => update((d) => void (d.signposts[i].classification = e.target.value as any))}>
                    <option value="leading">leading</option>
                    <option value="lagging">lagging</option>
                  </select>
                </td>
                <td>
                  <TextField value={s.unit} width={90} onCommit={(v) => update((d) => void (d.signposts[i].unit = v))} />
                </td>
                <td>
                  <select value={s.linkedEngineId ?? ""} onChange={(e) => update((d) => void (d.signposts[i].linkedEngineId = e.target.value || undefined))}>
                    <option value="">—</option>
                    {ws.engines.map((e) => (
                      <option key={e.id} value={e.id}>
                        {e.id}
                      </option>
                    ))}
                  </select>
                </td>
                <td>
                  <Sparkline values={series.map((r) => r.value)} threshold={ws.triggers.find((t) => t.signpostId === s.id)?.threshold} color={s.classification === "leading" ? C.mint : C.muted} />
                </td>
                <td className="num text-right">
                  {num(h.latest, 3)} <span className="text-[11px] text-faint">{h.latestPeriod}</span>
                </td>
                <td className="num text-right">{signedPct(h.monthlyTrend)}</td>
                <td className="num text-right">
                  <button className="text-info hover:underline" onClick={() => setOpen(s.id)}>
                    {h.readings}
                  </button>
                </td>
                <td>
                  <Btn
                    kind="ghost"
                    onClick={() =>
                      confirm(`Delete ${s.name} and its readings? Trigger rules on it must be removed first.`) &&
                      update((d) => {
                        if (d.triggers.some((t) => t.signpostId === s.id)) return alert("Remove trigger rules on this signpost first.");
                        d.signposts.splice(i, 1);
                        d.readings = d.readings.filter((r) => r.signpostId !== s.id);
                      })
                    }
                  >
                    ✕
                  </Btn>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {open && <ReadingsModal signpostId={open} onClose={() => setOpen(null)} />}
    </Panel>
  );
}

function ReadingsModal({ signpostId, onClose }: { signpostId: string; onClose: () => void }) {
  const { ws, update } = useWs();
  const sp = ws.signposts.find((s) => s.id === signpostId)!;
  const rows = ws.readings.map((r, i) => ({ r, i })).filter(({ r }) => r.signpostId === signpostId).sort((a, b) => (a.r.period < b.r.period ? 1 : -1));
  return (
    <Modal title={`Readings · ${sp.name}`} onClose={onClose}>
      <div className="max-h-[420px] overflow-auto">
        <table className="grid">
          <thead>
            <tr>
              <th>Period</th>
              <th className="text-right">Value</th>
              <th>Source</th>
              <th>Recorded</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {rows.map(({ r, i }) => (
              <tr key={i}>
                <td className="num">{r.period}</td>
                <td className="num text-right">{r.value}</td>
                <td>
                  <Badge tone="dim">{r.source}</Badge>
                </td>
                <td className="num text-[11px] text-faint">{r.recordedAt.slice(0, 16).replace("T", " ")}</td>
                <td>
                  <Btn kind="ghost" title="Remove erroneous reading" onClick={() => update((d) => void d.readings.splice(i, 1))}>
                    ✕
                  </Btn>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-2 text-[11px] text-faint">When several readings share a period, the most recently recorded one is used.</p>
    </Modal>
  );
}

function IngestPanel() {
  const { ws, reload, toast, saveState, refreshEvents } = useWs();
  const [sid, setSid] = useState(ws.signposts[0]?.id ?? "");
  const [period, setPeriod] = useState(addMonths(ws.asOfPeriod, 1));
  const [value, setValue] = useState("");
  const [errs, setErrs] = useState<string[]>([]);
  const [token, setToken] = useState<string | null>(null);
  const endpoint = `${location.origin.replace(":5173", ":8787")}/api/ingest/${ws.id}`;
  const afterIngest = async (r: { accepted: number; rejected: { reason: string }[]; fired: LedgerEvent[] }) => {
    await reload();
    await refreshEvents();
    toast(`${r.accepted} readings accepted${r.rejected.length ? `, ${r.rejected.length} rejected` : ""}`, r.rejected.length ? "error" : "info");
    r.fired.forEach((f) => toast(`TRIGGER FIRED: ${f.payload.ruleName} (${f.payload.firedAtPeriod})`, "fired"));
  };
  const busy = saveState === "pending" || saveState === "saving";
  return (
    <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
      <Panel title="Manual periodic entry">
        <div className="flex flex-wrap items-end gap-2">
          <Field label="Signpost">
            <select value={sid} onChange={(e) => setSid(e.target.value)}>
              {ws.signposts.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Period">
            <input value={period} onChange={(e) => setPeriod(e.target.value)} style={{ width: 80 }} className="num" />
          </Field>
          <Field label="Value">
            <input value={value} onChange={(e) => setValue(e.target.value)} style={{ width: 80 }} className="num" />
          </Field>
          <Btn
            kind="primary"
            disabled={busy || !sid || value === "" || !Number.isFinite(Number(value))}
            onClick={async () => {
              try {
                await afterIngest(await api.readings(ws.id, [{ signpostId: sid, period, value: Number(value) }], "manual"));
                setValue("");
              } catch (e) {
                toast(e instanceof ApiError ? (e.body?.errors ?? [e.message]).join("; ") : String(e), "error");
              }
            }}
          >
            Record
          </Btn>
        </div>
        <p className="mt-2 text-[11px] text-faint">Readings are evaluated against trigger rules immediately; a firing writes an immutable event.</p>
      </Panel>
      <Panel title="CSV upload">
        <label className="inline-block cursor-pointer rounded border border-line bg-surface-2 px-2.5 py-1 text-[12px] hover:border-info/60">
          Choose CSV…
          <input
            type="file"
            accept=".csv,text/csv"
            className="hidden"
            onChange={async (e) => {
              const f = e.target.files?.[0];
              e.target.value = "";
              if (!f) return;
              const r = importReadingsCsv(await f.text(), ws.signposts.map((s) => s.id));
              setErrs(r.errors);
              if (r.rows.length) {
                try {
                  await afterIngest(await api.readings(ws.id, r.rows.map(({ signpostId, period, value }) => ({ signpostId, period, value })), "csv"));
                } catch (err) {
                  toast(String(err), "error");
                }
              } else toast("No valid rows in CSV", "error");
            }}
          />
        </label>
        <Btn kind="ghost" onClick={() => download(`${ws.id}-readings.csv`, readingsToCsv(ws.readings), "text/csv")}>
          Export readings CSV
        </Btn>
        <p className="mt-2 text-[11px] text-faint">Columns: signpostId,period,value (period = YYYY-MM).</p>
        {errs.length > 0 && <pre className="mt-2 max-h-28 overflow-auto whitespace-pre-wrap text-[11px] text-breach">{errs.join("\n")}</pre>}
      </Panel>
      {IS_DEMO ? (
        <Panel title="Webhook / REST ingestion (CRM, billing, n8n, Make)">
          <p className="text-[12px] text-dim">Not available in this online demo, which has no server. Run KAIROS locally to push readings from other tools.</p>
        </Panel>
      ) : (
        <Panel title="Webhook / REST ingestion (CRM, billing, n8n, Make)">
          <div className="num break-all text-[11px] text-info">POST {endpoint}</div>
          <div className="mt-2 flex items-center gap-2 text-[11px]">
            <span className="text-dim">x-dapp-token:</span>
            <span className="num">{token ?? "••••••••••••"}</span>
            <Btn kind="ghost" onClick={() => setToken(token ? null : ws.webhookToken)}>
              {token ? "hide" : "reveal"}
            </Btn>
            <Btn
              kind="ghost"
              onClick={async () => {
                const r = await api.regenerateToken(ws.id);
                setToken(r.webhookToken);
                await reload();
                toast("Webhook token rotated");
              }}
            >
              rotate
            </Btn>
          </div>
          <pre className="num mt-2 overflow-auto rounded bg-bg p-2 text-[10.5px] text-dim">{`curl -X POST ${endpoint} \\
    -H 'content-type: application/json' \\
    -H 'x-dapp-token: <token>' \\
    -H 'x-dapp-source: hubspot' \\
    -d '{"readings":[{"signpostId":"${ws.signposts[0]?.id ?? "SP-1"}","period":"${addMonths(ws.asOfPeriod, 1)}","value":1.41}]}'`}</pre>
        </Panel>
      )}
    </div>
  );
}

function TriggersPanel() {
  const { ws, analysis, update } = useWs();
  const [editChecklist, setEditChecklist] = useState<string | null>(null);
  return (
    <Panel
      title="Pre-committed trigger rules — IF signpost op threshold FOR n periods THEN budget + transfer + owner"
      right={
        <Btn
          disabled={!ws.signposts.length}
          onClick={() => update((d) => void d.triggers.push({ id: newId("T", d.triggers), name: "New trigger", signpostId: d.signposts[0].id, operator: "<", threshold: 0, consecutivePeriods: 2, hysteresis: 0, contingencyBudget: 0, owner: "", checklist: [], enabled: false }))}
        >
          + Rule
        </Btn>
      }
    >
      <p className="mb-2 text-[11px] text-faint">Thresholds, operators, periods, hysteresis, budgets, owners and enablement are governed: changes require a logged rationale.</p>
      <div className="overflow-x-auto">
        <table className="grid">
          <thead>
            <tr>
              <th>Rule</th>
              <th>IF signpost</th>
              <th>op</th>
              <th className="text-right">threshold</th>
              <th className="text-right">FOR n</th>
              <th className="text-right">hysteresis</th>
              <th className="text-right">budget</th>
              <th>transfer</th>
              <th>owner</th>
              <th>on</th>
              <th>Evaluation</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {ws.triggers.map((t, i) => {
              const ev = analysis.triggers[i];
              return (
                <tr key={t.id}>
                  <td>
                    <TextField value={t.name} width={170} onCommit={(v) => update((d) => void (d.triggers[i].name = v))} />
                    <div className="num text-[11px] text-faint">
                      {t.id} ·{" "}
                      <button className="text-info" onClick={() => setEditChecklist(t.id)}>
                        checklist ({t.checklist.length})
                      </button>
                    </div>
                  </td>
                  <td>
                    <select value={t.signpostId} onChange={(e) => update((d) => void (d.triggers[i].signpostId = e.target.value))}>
                      {ws.signposts.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td>
                    <select value={t.operator} onChange={(e) => update((d) => void (d.triggers[i].operator = e.target.value as any))}>
                      {["<", "<=", ">", ">="].map((o) => (
                        <option key={o}>{o}</option>
                      ))}
                    </select>
                  </td>
                  <td className="text-right">
                    <NumField value={t.threshold} width={65} onCommit={(v) => update((d) => void (d.triggers[i].threshold = v))} />
                  </td>
                  <td className="text-right">
                    <NumField value={t.consecutivePeriods} width={35} min={1} onCommit={(v) => update((d) => void (d.triggers[i].consecutivePeriods = Math.round(v)))} />
                  </td>
                  <td className="text-right">
                    <NumField value={t.hysteresis} width={50} min={0} onCommit={(v) => update((d) => void (d.triggers[i].hysteresis = v))} />
                  </td>
                  <td className="text-right">
                    <NumField value={t.contingencyBudget} width={85} min={0} onCommit={(v) => update((d) => void (d.triggers[i].contingencyBudget = v))} />
                  </td>
                  <td>
                    <select value={t.transferStationId ?? ""} onChange={(e) => update((d) => void (d.triggers[i].transferStationId = e.target.value || undefined))}>
                      <option value="">—</option>
                      {ws.stations.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.id} → {ws.pathways.find((p) => p.id === s.toPathwayId)?.name}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td>
                    <TextField value={t.owner} width={100} onCommit={(v) => update((d) => void (d.triggers[i].owner = v))} />
                  </td>
                  <td>
                    <input type="checkbox" checked={t.enabled} onChange={(e) => update((d) => void (d.triggers[i].enabled = e.target.checked))} />
                  </td>
                  <td>
                    <div className="flex items-center gap-2">
                      <Badge>{ev.state}</Badge>
                      <span className="num text-[11px] text-faint">
                        streak {ev.streak}/{t.consecutivePeriods}
                      </span>
                    </div>
                    <div className="mt-1 flex gap-[2px]">
                      {ev.history.slice(-12).map((h) => (
                        <span
                          key={h.period}
                          title={`${h.period}: ${h.value} → ${h.state}${h.breach ? " (breach)" : h.cleared ? "" : " (dead band)"}`}
                          className="h-3 w-3 rounded-[2px]"
                          style={{ background: h.state === "FIRED" ? C.coral : h.breach ? C.amber : h.cleared ? "rgb(112 200 188 / 35%)" : C.lineStrong }}
                        />
                      ))}
                    </div>
                  </td>
                  <td>
                    <Btn kind="ghost" onClick={() => confirm(`Delete rule ${t.name}? (governed — rationale required)`) && update((d) => void d.triggers.splice(i, 1))}>
                      ✕
                    </Btn>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {editChecklist && <ChecklistEditor ruleId={editChecklist} onClose={() => setEditChecklist(null)} />}
    </Panel>
  );
}

function ChecklistEditor({ ruleId, onClose }: { ruleId: string; onClose: () => void }) {
  const { ws, update } = useWs();
  const i = ws.triggers.findIndex((t) => t.id === ruleId);
  const t = ws.triggers[i];
  return (
    <Modal title={`Pivot execution checklist · ${t.name}`} onClose={onClose}>
      <p className="mb-2 text-[11px] text-dim">These steps unlock automatically when the trigger fires, without waiting for annual planning.</p>
      {t.checklist.map((c, k) => (
        <div key={c.id} className="mb-1 flex items-center gap-2">
          <span className="num w-5 text-faint">{k + 1}.</span>
          <TextField value={c.text} width="100%" onCommit={(v) => update((d) => void (d.triggers[i].checklist[k].text = v))} />
          <Btn kind="ghost" onClick={() => update((d) => void d.triggers[i].checklist.splice(k, 1))}>
            ✕
          </Btn>
        </div>
      ))}
      <Btn onClick={() => update((d) => void d.triggers[i].checklist.push({ id: `c${Date.now().toString(36)}`, text: "New step" }))}>+ Step</Btn>
    </Modal>
  );
}

function FiredPanel() {
  const { ws, events, refreshEvents, toast } = useWs();
  const [resetFor, setResetFor] = useState<LedgerEvent | null>(null);
  const fires = events.filter((e) => e.type === "trigger.fired").reverse();
  const steps = events.filter((e) => e.type === "checklist.step");
  const resets = events.filter((e) => e.type === "trigger.reset");
  const stepDone = (fireId: number, stepId: string) => {
    const last = steps.filter((s) => s.payload.fireEventId === fireId && s.payload.stepId === stepId).at(-1);
    return last ? { done: last.payload.done as boolean, actor: last.actor, at: last.createdAt } : null;
  };
  if (!fires.length) return <Panel title="Fired triggers & execution checklists"><Empty>No trigger has fired. Pre-committed contingencies stay locked until a rule fires.</Empty></Panel>;
  return (
    <Panel title="Fired triggers & execution checklists (immutable event records)">
      <div className="grid grid-cols-1 gap-3 xl:grid-cols-2">
        {fires.map((f) => {
          const p = f.payload;
          const wasReset = resets.some((r) => r.payload.ruleId === p.ruleId && r.id > f.id);
          const doneCount = (p.checklist as { id: string }[]).filter((c) => stepDone(f.id, c.id)?.done).length;
          return (
            <div key={f.id} className={`rounded border p-3 ${wasReset ? "border-line opacity-70" : "border-breach/50 bg-breach/[0.06]"}`}>
              <div className="flex items-center gap-2">
                <Badge tone={wasReset ? "dim" : "breach"}>{wasReset ? "RESET" : "FIRED"}</Badge>
                <span className="font-semibold">{p.ruleName}</span>
                <span className="num ml-auto text-[11px] text-faint">
                  event #{f.id} · {f.createdAt.slice(0, 16).replace("T", " ")}
                </span>
              </div>
              <div className="num mt-1 text-[11px] text-dim">{p.condition}</div>
              <div className="mt-1 text-[12px]">
                Fired at <b className="num">{p.firedAtPeriod}</b> · contingency <b className="num">{money(p.contingencyBudget, ws.currency)}</b> · owner <b>{p.owner}</b>
                {p.transferTo && (
                  <>
                    {" "}
                    · transfer → <b>{p.transferTo}</b>
                  </>
                )}
              </div>
              <div className="num mt-1 text-[11px] text-faint">evidence: {(p.evidence as any[]).map((h) => `${h.period}=${h.value}`).join("  ")}</div>
              <div className="mt-2 text-[11px] uppercase tracking-[0.08em] text-faint">
                Execution checklist {doneCount}/{p.checklist.length}
              </div>
              {(p.checklist as { id: string; text: string }[]).map((c) => {
                const s = stepDone(f.id, c.id);
                return (
                  <label key={c.id} className="flex items-start gap-2 py-0.5 text-[12px]">
                    <input
                      type="checkbox"
                      className="mt-0.5"
                      checked={!!s?.done}
                      onChange={async (e) => {
                        await api.postEvent(ws.id, "checklist.step", { fireEventId: f.id, stepId: c.id, done: e.target.checked });
                        refreshEvents();
                      }}
                    />
                    <span className={s?.done ? "text-dim line-through" : ""}>{c.text}</span>
                    {s && <span className="ml-auto text-[11px] whitespace-nowrap text-faint">{s.actor}</span>}
                  </label>
                );
              })}
              {!wasReset && (
                <div className="mt-2">
                  <Btn kind="ghost" onClick={() => setResetFor(f)}>
                    Reset & re-arm (governed)…
                  </Btn>
                </div>
              )}
            </div>
          );
        })}
      </div>
      {resetFor && (
        <ResetModal
          fire={resetFor}
          onClose={() => setResetFor(null)}
          onDone={async () => {
            setResetFor(null);
            await refreshEvents();
            toast("Trigger reset and re-armed; logged to audit ledger");
          }}
        />
      )}
    </Panel>
  );
}

function ResetModal({ fire, onClose, onDone }: { fire: LedgerEvent; onClose: () => void; onDone: () => void }) {
  const { ws } = useWs();
  const latest = normalizeSeries(ws.readings, fire.payload.signpostId).at(-1)?.period ?? fire.payload.firedAtPeriod;
  const [why, setWhy] = useState("");
  const [after, setAfter] = useState(latest);
  return (
    <Modal title={`Reset ${fire.payload.ruleName}`} onClose={onClose}>
      <p className="text-[12px] text-dim">The fire event stays in the ledger. Readings up to and including the chosen period are ignored for re-evaluation, so the rule re-arms from fresh data.</p>
      <div className="mt-3 flex gap-3">
        <Field label="Ignore readings through">
          <input className="num" value={after} onChange={(e) => setAfter(e.target.value)} style={{ width: 90 }} />
        </Field>
      </div>
      <textarea className="mt-3 w-full" rows={3} placeholder="Rationale (logged)" value={why} onChange={(e) => setWhy(e.target.value)} />
      <div className="mt-3 flex justify-end">
        <Btn
          kind="primary"
          disabled={why.trim().length < 5}
          onClick={async () => {
            await api.postEvent(ws.id, "trigger.reset", { ruleId: fire.payload.ruleId, resetAfterPeriod: after, rationale: why.trim() });
            onDone();
          }}
        >
          Log reset
        </Btn>
      </div>
    </Modal>
  );
}
