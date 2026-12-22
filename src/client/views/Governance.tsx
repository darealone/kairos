import { useEffect, useMemo, useState } from "react";
import { analyzeWorkspace } from "../../engine/analyze";
import { DRIVER_LABEL } from "../../engine/economics";
import { num, signedPct } from "../../engine/format";
import type { LedgerEvent, Workspace } from "../../engine/types";
import { api, ApiError, download, IS_DEMO } from "../api";
import { useWs } from "../store";
import { Badge, Btn, Empty, Field, Modal, Panel } from "../ui";
import { MultiIdSelect } from "./Baseline";
import { describeEvent } from "./Overview";

export function GovernanceView() {
  return (
    <div className="space-y-4">
      <RedTeamPanel />
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <DissentPanel />
        <BriefPanel />
      </div>
      <SnapshotsPanel />
      <AuditPanel />
    </div>
  );
}

const CAT_TONE: Record<string, any> = { single_future_bias: "breach", kpi_incentive_conflict: "warn", lock_in: "locked", lead_time: "warn", hidden_assumption: "info", cascade: "info", signpost_gap: "warn", trigger_design: "warn", other: "dim" };

function RedTeamPanel() {
  const { ws, events, llm, refreshEvents, toast } = useWs();
  const runs = events.filter((e) => e.type === "ai.redteam").reverse();
  const [sel, setSel] = useState<number | null>(null);
  const [focus, setFocus] = useState("");
  const [busy, setBusy] = useState(false);
  const run = runs.find((r) => r.id === sel) ?? runs[0];
  const nameOf = (id: string) =>
    [...ws.engines, ...ws.assumptions.map((a) => ({ id: a.id, name: a.statement })), ...ws.signposts, ...ws.triggers, ...ws.pathways, ...ws.stations.map((s) => ({ id: s.id, name: s.activationCondition })), ...ws.lockIns, ...ws.leadTimes.map((l) => ({ id: l.id, name: l.alternativeName })), ...ws.factors, ...ws.bets].find((x) => x.id === id)?.name ?? id;

  return (
    <Panel
      title="07 · Adversarial red-team console (evidence-bound)"
      right={
        <>
          {runs.length > 0 && (
            <select value={run?.id} onChange={(e) => setSel(Number(e.target.value))}>
              {runs.map((r) => (
                <option key={r.id} value={r.id}>
                  #{r.id} · {r.createdAt.slice(0, 16).replace("T", " ")} · {r.actor}
                </option>
              ))}
            </select>
          )}
        </>
      }
    >
      <div className="mb-3 flex gap-2">
        <input className="flex-1" placeholder="Optional focus, e.g. 'Are our KPIs rewarding the content team for ignoring click-to-demo decay?'" value={focus} onChange={(e) => setFocus(e.target.value)} />
        <Btn
          kind="primary"
          disabled={busy || !llm.configured}
          title={llm.configured ? `Serializes Modules 1–6 state and sends it to ${llm.model}` : "Set ANTHROPIC_API_KEY in .env"}
          onClick={async () => {
            setBusy(true);
            try {
              const r = await api.redteam(ws.id, focus);
              await refreshEvents();
              setSel(r.eventId);
            } catch (e) {
              toast(e instanceof ApiError ? `${e.body?.error}: ${e.body?.message ?? ""}` : String(e), "error");
            } finally {
              setBusy(false);
            }
          }}
        >
          {busy ? "Attacking the plan…" : "Attack the plan"}
        </Btn>
      </div>
      {!llm.configured && (
        <div className="mb-3 rounded border border-line p-2 text-[12px] text-dim">
          {IS_DEMO ? (
            <>The AI red team is off in this online demo. Run KAIROS locally with an API key to use it.</>
          ) : (
            <><Badge tone="dim">LLM_NOT_CONFIGURED</Badge> Add <span className="num">ANTHROPIC_API_KEY</span> to <span className="num">.env</span> and restart the API.</>
          )}{" "}
          The model only receives pre-computed numbers, must cite workspace IDs, and uncited critiques are rejected server-side.
        </div>
      )}
      {!run ? (
        <Empty>No red-team runs yet.</Empty>
      ) : (
        <div>
          <div className="mb-3 rounded border border-locked/30 bg-locked/5 p-2 text-[12.5px]">
            <span className="text-[11px] font-semibold tracking-[0.1em] text-locked">VERDICT · {run.payload.model}</span>
            <div>{run.payload.verdict}</div>
          </div>
          <div className="space-y-2">
            {run.payload.critiques.map((c: any, i: number) => (
              <div key={i} className="rounded border border-line p-2.5">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="num text-[11px] text-breach">{"■".repeat(c.severity)}<span className="text-line">{"■".repeat(5 - c.severity)}</span></span>
                  <Badge tone={CAT_TONE[c.category] ?? "dim"}>{c.category.replaceAll("_", " ")}</Badge>
                  {c.status === "INSUFFICIENT_DATA" && <Badge tone="dim">INSUFFICIENT_DATA</Badge>}
                  <span className="font-semibold">{c.title}</span>
                </div>
                <div className="mt-1 text-[12.5px]">{c.attack}</div>
                {c.quotedEvidence?.length > 0 && <div className="num mt-1 text-[11px] text-dim">evidence: {c.quotedEvidence.join(" · ")}</div>}
                <div className="mt-1 text-[12px] text-info">Test: {c.recommendedTest}</div>
                <div className="mt-1 flex flex-wrap gap-1">
                  {c.citedIds.map((id: string) => (
                    <span key={id} title={nameOf(id)} className="num rounded border border-line px-1 text-[11px] text-dim">
                      {id}
                    </span>
                  ))}
                </div>
                {c.missingData?.length > 0 && <div className="mt-1 text-[11px] text-warn">Missing: {c.missingData.join("; ")}</div>}
              </div>
            ))}
          </div>
          {run.payload.rejected?.length > 0 && (
            <details className="mt-2 text-[11px] text-faint">
              <summary>{run.payload.rejected.length} critiques rejected (no valid citations)</summary>
              {run.payload.rejected.map((r: any, i: number) => (
                <div key={i}>
                  — {r.title}: {r.reason}
                </div>
              ))}
            </details>
          )}
        </div>
      )}
    </Panel>
  );
}

function DissentPanel() {
  const { ws, events, refreshEvents, toast } = useWs();
  const [open, setOpen] = useState(false);
  const [resolve, setResolve] = useState<LedgerEvent | null>(null);
  const signals = events.filter((e) => e.type === "dissent.signal").reverse();
  const resolutions = events.filter((e) => e.type === "dissent.resolution");
  return (
    <Panel title="Dissent & evidence ledger (append-only)" right={<Btn kind="primary" onClick={() => setOpen(true)}>Record early warning</Btn>}>
      {signals.length === 0 ? (
        <Empty>No signals recorded.</Empty>
      ) : (
        <div className="space-y-2">
          {signals.map((s) => {
            const hist = resolutions.filter((r) => r.payload.signalId === s.id);
            const status = hist.at(-1)?.payload.status ?? "OPEN";
            return (
              <div key={s.id} className="rounded border border-line p-2.5">
                <div className="flex items-center gap-2">
                  <Badge>{status}</Badge>
                  <span className="num text-[11px] text-faint">
                    #{s.id} · {s.createdAt.slice(0, 10)} · {s.actor} · severity {s.payload.severity}
                  </span>
                  <span className="ml-auto">
                    <Btn kind="ghost" onClick={() => setResolve(s)}>
                      Leadership response…
                    </Btn>
                  </span>
                </div>
                <div className="mt-1 text-[12.5px]">{s.payload.summary}</div>
                {s.payload.evidence && <div className="mt-1 text-[11.5px] text-dim">Evidence: {s.payload.evidence}</div>}
                <div className="mt-1 flex flex-wrap gap-1">
                  {s.payload.linkedIds.map((id: string) => (
                    <span key={id} className="num rounded border border-line px-1 text-[11px] text-dim">
                      {id}
                    </span>
                  ))}
                </div>
                {hist.map((h) => (
                  <div key={h.id} className="mt-1 border-l-2 border-line pl-2 text-[11.5px] text-dim">
                    <Badge>{h.payload.status}</Badge> {h.actor} · {h.createdAt.slice(0, 10)}: {h.payload.rationale}
                  </div>
                ))}
              </div>
            );
          })}
        </div>
      )}
      {open && <SignalModal onClose={() => setOpen(false)} onDone={async () => (setOpen(false), await refreshEvents(), toast("Signal recorded in ledger"))} />}
      {resolve && (
        <ResolveModal
          signal={resolve}
          onClose={() => setResolve(null)}
          onDone={async () => {
            setResolve(null);
            await refreshEvents();
          }}
        />
      )}
      <p className="mt-2 text-[11px] text-faint">Institutional memory independent of departmental bonuses: entries cannot be edited or deleted; responses are appended.</p>
      {ws.id && null}
    </Panel>
  );
}

function SignalModal({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const { ws, toast } = useWs();
  const [summary, setSummary] = useState("");
  const [evidence, setEvidence] = useState("");
  const [linked, setLinked] = useState<string[]>([]);
  const [severity, setSeverity] = useState(3);
  const opts = [...ws.assumptions.map((a) => ({ id: a.id, label: a.statement })), ...ws.signposts.map((s) => ({ id: s.id, label: s.name })), ...ws.triggers.map((t) => ({ id: t.id, label: t.name })), ...ws.engines.map((e) => ({ id: e.id, label: e.name })), ...ws.lockIns.map((l) => ({ id: l.id, label: l.name }))];
  return (
    <Modal title="Record an early-warning signal" onClose={onClose}>
      <div className="space-y-3">
        <Field label="What are you seeing?">
          <textarea rows={3} value={summary} onChange={(e) => setSummary(e.target.value)} />
        </Field>
        <Field label="Evidence (source, data, link)">
          <textarea rows={2} value={evidence} onChange={(e) => setEvidence(e.target.value)} />
        </Field>
        <Field label="Link to assumptions / signposts / triggers / engines / lock-ins">
          <MultiIdSelect options={opts} value={linked} onChange={setLinked} />
        </Field>
        <Field label={`Severity: ${severity}`}>
          <input type="range" min={1} max={5} value={severity} onChange={(e) => setSeverity(Number(e.target.value))} />
        </Field>
      </div>
      <div className="mt-3 flex justify-end">
        <Btn
          kind="primary"
          disabled={summary.trim().length < 5}
          onClick={async () => {
            try {
              await api.postEvent(ws.id, "dissent.signal", { summary: summary.trim(), evidence: evidence.trim(), linkedIds: linked, severity });
              onDone();
            } catch (e) {
              toast(String(e), "error");
            }
          }}
        >
          Append to ledger
        </Btn>
      </div>
    </Modal>
  );
}

function ResolveModal({ signal, onClose, onDone }: { signal: LedgerEvent; onClose: () => void; onDone: () => void }) {
  const { ws } = useWs();
  const [status, setStatus] = useState<"ACTED" | "DEFERRED" | "DISMISSED">("ACTED");
  const [why, setWhy] = useState("");
  return (
    <Modal title={`Leadership response to signal #${signal.id}`} onClose={onClose}>
      <div className="mb-2 text-[12px] text-dim">{signal.payload.summary}</div>
      <div className="flex gap-2">
        {(["ACTED", "DEFERRED", "DISMISSED"] as const).map((s) => (
          <Btn key={s} kind={status === s ? "primary" : "default"} onClick={() => setStatus(s)}>
            {s}
          </Btn>
        ))}
      </div>
      <textarea className="mt-3 w-full" rows={3} placeholder="Rationale (permanent)" value={why} onChange={(e) => setWhy(e.target.value)} />
      <div className="mt-3 flex justify-end">
        <Btn
          kind="primary"
          disabled={why.trim().length < 5}
          onClick={async () => {
            await api.postEvent(ws.id, "dissent.resolution", { signalId: signal.id, status, rationale: why.trim() });
            onDone();
          }}
        >
          Append response
        </Btn>
      </div>
    </Modal>
  );
}

function BriefPanel() {
  const { ws, lockInSim, saveState } = useWs();
  const [md, setMd] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const gen = async () => {
    setBusy(true);
    try {
      setMd(await api.brief(ws.id, "md", lockInSim));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Panel
      title="Executive decision brief exporter"
      right={
        <>
          <Btn kind="primary" onClick={gen} disabled={busy || saveState === "pending" || saveState === "saving"}>
            {busy ? "Computing…" : md ? "Regenerate" : "Generate brief"}
          </Btn>
          <Btn disabled={!md} onClick={() => md && download(`${ws.id}-board-brief-${ws.asOfPeriod}.md`, md, "text/markdown")}>
            .md
          </Btn>
          <Btn onClick={async () => download(`${ws.id}-board-brief-${ws.asOfPeriod}.json`, JSON.stringify(await api.brief(ws.id, "json", lockInSim), null, 2), "application/json")}>.json</Btn>
          <Btn disabled={!md} onClick={() => md && printBrief(md)}>
            Print
          </Btn>
        </>
      }
    >
      {md ? (
        <div className="md max-h-[520px] overflow-auto text-[12px]" dangerouslySetInnerHTML={{ __html: renderMarkdown(md) }} />
      ) : (
        <Empty>Generates a deterministic board brief (tipping points, signpost health, fired triggers, lock-in risk, seeded stress test, value-weighted recommendation, dissent ledger). No LLM involved.</Empty>
      )}
    </Panel>
  );
}

function esc(s: string) {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}
function inline(s: string) {
  return esc(s).replace(/\*\*(.+?)\*\*/g, "<b>$1</b>").replace(/_(.+?)_/g, "<i>$1</i>");
}
/** Minimal Markdown renderer for the brief (headings, tables, lists, paragraphs). */
export function renderMarkdown(md: string): string {
  const out: string[] = [];
  const lines = md.split("\n");
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    if (l.startsWith("# ")) out.push(`<h1>${inline(l.slice(2))}</h1>`);
    else if (l.startsWith("## ")) out.push(`<h2>${inline(l.slice(3))}</h2>`);
    else if (l.startsWith("|")) {
      const rows: string[] = [];
      while (i < lines.length && lines[i].startsWith("|")) rows.push(lines[i++]);
      i--;
      const cells = (r: string) => r.slice(1, -1).split("|").map((c) => c.trim());
      const body = rows.filter((r) => !/^\|[-| ]+\|$/.test(r));
      out.push(`<table><thead><tr>${cells(body[0]).map((c) => `<th>${inline(c)}</th>`).join("")}</tr></thead><tbody>${body.slice(1).map((r) => `<tr>${cells(r).map((c) => `<td>${inline(c)}</td>`).join("")}</tr>`).join("")}</tbody></table>`);
    } else if (/^(- |\d+\. )/.test(l)) out.push(`<div style="margin-left:8px">${inline(l)}</div>`);
    else if (l === "---") out.push("<hr style='border-color:#37595F;margin:12px 0'/>");
    else if (l.trim()) out.push(`<p>${inline(l)}</p>`);
  }
  return out.join("\n");
}

function printBrief(md: string) {
  const w = window.open("", "_blank");
  if (!w) return;
  w.document.write(`<html><head><title>KAIROS board brief</title><style>body{font:12px/1.5 -apple-system,Helvetica,sans-serif;max-width:900px;margin:24px auto;color:#111}table{border-collapse:collapse;margin:6px 0}td,th{border:1px solid #bbb;padding:3px 8px;text-align:left}h2{margin-top:20px;border-bottom:1px solid #ccc}</style></head><body>${renderMarkdown(md)}</body></html>`);
  w.document.close();
  w.print();
}

function SnapshotsPanel() {
  const { ws, analysis, refreshEvents, toast } = useWs();
  const [snaps, setSnaps] = useState<{ id: number; label: string; createdAt: string }[]>([]);
  const [label, setLabel] = useState(`${ws.asOfPeriod} quarterly review`);
  const [cmp, setCmp] = useState<Workspace | null>(null);
  const load = () => api.snapshots(ws.id).then(setSnaps);
  useEffect(() => {
    load();
  }, [ws.id]);
  const prev = useMemo(() => (cmp ? analyzeWorkspace(cmp) : null), [cmp]);
  return (
    <Panel
      title="Versioned snapshots — how assumptions and tipping points evolved"
      right={
        <>
          <input value={label} onChange={(e) => setLabel(e.target.value)} style={{ width: 220 }} />
          <Btn
            kind="primary"
            onClick={async () => {
              await api.createSnapshot(ws.id, label);
              await load();
              await refreshEvents();
              toast("Snapshot saved (immutable)");
            }}
          >
            Snapshot now
          </Btn>
        </>
      }
    >
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[280px_1fr]">
        <div className="max-h-[300px] overflow-auto">
          {snaps.length === 0 && <Empty>No snapshots yet.</Empty>}
          {snaps.map((s) => (
            <button key={s.id} onClick={async () => setCmp(await api.snapshot(ws.id, s.id))} className="block w-full border-b border-line px-2 py-1.5 text-left text-[12px] hover:bg-surface-2">
              <div>{s.label}</div>
              <div className="num text-[11px] text-faint">
                #{s.id} · {s.createdAt.slice(0, 16).replace("T", " ")}
              </div>
            </button>
          ))}
        </div>
        <div>
          {!cmp || !prev ? (
            <Empty>Select a snapshot to compare against the current state.</Empty>
          ) : (
            <>
              <div className="mb-2 text-[11px] text-dim">
                Snapshot as-of <span className="num">{cmp.asOfPeriod}</span> vs current <span className="num">{ws.asOfPeriod}</span>
              </div>
              <table className="grid">
                <thead>
                  <tr>
                    <th>Engine</th>
                    <th>Most fragile (then → now)</th>
                    <th className="text-right">ATP move then</th>
                    <th className="text-right">ATP move now</th>
                    <th className="text-right">LTV:CAC then → now</th>
                  </tr>
                </thead>
                <tbody>
                  {analysis.engines.map((e) => {
                    const p = prev.engines.find((x) => x.engineId === e.engineId);
                    return (
                      <tr key={e.engineId}>
                        <td>{ws.engines.find((x) => x.id === e.engineId)?.name}</td>
                        <td className="text-dim">
                          {p?.mostFragile ? DRIVER_LABEL[p.mostFragile.driver] : "—"} → {e.mostFragile ? DRIVER_LABEL[e.mostFragile.driver] : "—"}
                        </td>
                        <td className="num text-right">{p ? signedPct(p.mostFragile?.changePct) : "new"}</td>
                        <td className="num text-right">{signedPct(e.mostFragile?.changePct)}</td>
                        <td className="num text-right">
                          {p ? num(p.metrics.ltvToCac, 2) : "—"} → {num(e.metrics.ltvToCac, 2)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              <table className="grid mt-3">
                <thead>
                  <tr>
                    <th>Lead-time scenario</th>
                    <th>Status then → now</th>
                    <th className="text-right">PONR then → now (mo)</th>
                  </tr>
                </thead>
                <tbody>
                  {analysis.leadTimes.map((l) => {
                    const p = prev.leadTimes.find((x) => x.configId === l.configId);
                    return (
                      <tr key={l.configId}>
                        <td className="num">{l.configId}</td>
                        <td>
                          {p ? <Badge>{p.status}</Badge> : "—"} → <Badge>{l.status}</Badge>
                        </td>
                        <td className="num text-right">
                          {p ? num(p.pointOfNoReturnMonths) : "—"} → {num(l.pointOfNoReturnMonths)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              <div className="mt-3 text-[12px] text-dim">
                Assumptions: {cmp.assumptions.length} → {ws.assumptions.length} · verified {cmp.assumptions.filter((a) => a.verified).length} → {ws.assumptions.filter((a) => a.verified).length} · mean fragility{" "}
                {num(cmp.assumptions.reduce((a, x) => a + x.fragility, 0) / (cmp.assumptions.length || 1), 2)} → {num(ws.assumptions.reduce((a, x) => a + x.fragility, 0) / (ws.assumptions.length || 1), 2)}
              </div>
            </>
          )}
        </div>
      </div>
    </Panel>
  );
}

function AuditPanel() {
  const { events } = useWs();
  const [filter, setFilter] = useState("all");
  const types = ["all", ...new Set(events.map((e) => e.type))];
  const rows = [...events].reverse().filter((e) => filter === "all" || e.type === filter);
  return (
    <Panel
      title={`Immutable ledger (${events.length} events)`}
      right={
        <>
          <select value={filter} onChange={(e) => setFilter(e.target.value)}>
            {types.map((t) => (
              <option key={t}>{t}</option>
            ))}
          </select>
          <Btn onClick={() => download("ledger.json", JSON.stringify(events, null, 2), "application/json")}>Export</Btn>
        </>
      }
    >
      <div className="max-h-[420px] overflow-auto">
        <table className="grid">
          <thead>
            <tr>
              <th>#</th>
              <th>Time (UTC)</th>
              <th>Type</th>
              <th>Actor</th>
              <th>Detail</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((e) => (
              <tr key={e.id}>
                <td className="num text-faint">{e.id}</td>
                <td className="num text-[11px] text-dim whitespace-nowrap">{e.createdAt.replace("T", " ").slice(0, 19)}</td>
                <td>
                  <Badge tone={e.type === "trigger.fired" ? "breach" : e.type === "audit.change" ? "info" : "dim"}>{e.type}</Badge>
                </td>
                <td className="text-dim">{e.actor}</td>
                <td>
                  {describeEvent(e)}
                  {e.type === "audit.change" &&
                    e.payload.changes?.map((c: any, i: number) => (
                      <div key={i} className="num text-[10.5px] text-faint">
                        {c.label}: {JSON.stringify(c.before)} → {JSON.stringify(c.after)}
                      </div>
                    ))}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Panel>
  );
}
