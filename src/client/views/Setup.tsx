import { useState } from "react";
import type { Workspace } from "../../engine/types";
import { api, ApiError } from "../api";
import { Btn, Field, Modal } from "../ui";

export function SetupWizard({ onClose, onCreated }: { onClose: () => void; onCreated: (ws: Workspace) => void }) {
  const now = new Date();
  const [step, setStep] = useState(0);
  const [err, setErr] = useState<string | null>(null);
  const [mode, setMode] = useState<"blank" | "import">("blank");
  const [json, setJson] = useState("");
  const [s, setS] = useState({
    name: "",
    industry: "",
    currency: "USD",
    asOfPeriod: `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`,
    cashOnHand: 0,
    corporateOverheadMonthly: 0,
    minimumCashFloor: 0,
    engineName: "",
  });
  const set = (k: keyof typeof s, v: string | number) => setS({ ...s, [k]: v });

  const create = async () => {
    setErr(null);
    try {
      const ws = mode === "blank" ? await api.create({ mode: "blank", setup: s }) : await api.create({ mode: "import", workspace: JSON.parse(json) });
      onCreated(ws);
    } catch (e) {
      setErr(e instanceof ApiError ? (e.body?.errors ?? [e.message]).join("\n") : String(e));
    }
  };

  return (
    <Modal title="Blank company setup" onClose={onClose}>
      <div className="mb-3 flex gap-2">
        <Btn kind={mode === "blank" ? "primary" : "default"} onClick={() => setMode("blank")}>
          Guided setup
        </Btn>
        <Btn kind={mode === "import" ? "primary" : "default"} onClick={() => setMode("import")}>
          Import workspace JSON
        </Btn>
      </div>
      {mode === "import" ? (
        <div className="space-y-2">
          <p className="text-[12px] text-dim">Paste a workspace JSON exported from this app (Baseline → Export JSON). It is validated against the strict schema and referential-integrity rules.</p>
          <textarea className="num h-60 w-full text-[11px]" value={json} onChange={(e) => setJson(e.target.value)} />
          <input
            type="file"
            accept=".json,application/json"
            onChange={async (e) => {
              const f = e.target.files?.[0];
              if (f) setJson(await f.text());
            }}
          />
        </div>
      ) : step === 0 ? (
        <div className="grid grid-cols-2 gap-3">
          <Field label="Company name">
            <input value={s.name} onChange={(e) => set("name", e.target.value)} autoFocus />
          </Field>
          <Field label="Industry">
            <input value={s.industry} onChange={(e) => set("industry", e.target.value)} />
          </Field>
          <Field label="Currency (ISO)">
            <input value={s.currency} maxLength={3} onChange={(e) => set("currency", e.target.value.toUpperCase())} />
          </Field>
          <Field label="As-of period (YYYY-MM)">
            <input value={s.asOfPeriod} onChange={(e) => set("asOfPeriod", e.target.value)} />
          </Field>
        </div>
      ) : step === 1 ? (
        <div className="grid grid-cols-2 gap-3">
          <Field label="Cash on hand">
            <input type="number" value={s.cashOnHand} onChange={(e) => set("cashOnHand", Number(e.target.value))} />
          </Field>
          <Field label="Corporate overhead / month (unallocated)">
            <input type="number" value={s.corporateOverheadMonthly} onChange={(e) => set("corporateOverheadMonthly", Number(e.target.value))} />
          </Field>
          <Field label="Minimum survivable cash floor">
            <input type="number" value={s.minimumCashFloor} onChange={(e) => set("minimumCashFloor", Number(e.target.value))} />
          </Field>
        </div>
      ) : (
        <div className="space-y-3">
          <Field label="Name of your primary revenue engine">
            <input value={s.engineName} placeholder="e.g. Inbound self-serve" onChange={(e) => set("engineName", e.target.value)} />
          </Field>
          <p className="text-[12px] text-dim">
            You'll enter its funnel, pricing, margin, churn and spend in <b>Baseline</b>. Until real inputs exist, tipping points and stress tests report INSUFFICIENT_DATA instead of guessing.
          </p>
        </div>
      )}
      {err && <pre className="mt-3 max-h-40 overflow-auto whitespace-pre-wrap rounded border border-breach/40 p-2 text-[11px] text-breach">{err}</pre>}
      <div className="mt-4 flex justify-between">
        {mode === "blank" && step > 0 ? <Btn onClick={() => setStep(step - 1)}>Back</Btn> : <span />}
        {mode === "blank" && step < 2 ? (
          <Btn kind="primary" disabled={step === 0 && !s.name} onClick={() => setStep(step + 1)}>
            Next
          </Btn>
        ) : (
          <Btn kind="primary" onClick={create} disabled={mode === "import" ? !json : !s.name}>
            Create workspace
          </Btn>
        )}
      </div>
    </Modal>
  );
}
