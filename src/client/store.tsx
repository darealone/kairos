import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { analyzeWorkspace, type WorkspaceAnalysis } from "../engine/analyze";
import type { LedgerEvent, Workspace } from "../engine/types";
import { api, ApiError, type GovernedChange } from "./api";

interface Ctx {
  ws: Workspace;
  analysis: WorkspaceAnalysis;
  events: LedgerEvent[];
  lockInSim: boolean;
  setLockInSim: (v: boolean) => void;
  /** Apply a change locally and persist (debounced). Governed changes prompt for a rationale. */
  update: (fn: (draft: Workspace) => void) => void;
  saveState: "idle" | "pending" | "saving" | "error";
  saveError: string | null;
  refreshEvents: () => Promise<void>;
  reload: () => Promise<void>;
  toast: (msg: string, kind?: "info" | "error" | "fired") => void;
  pendingRationale: { changes: GovernedChange[] } | null;
  confirmRationale: (rationale: string) => Promise<void>;
  cancelRationale: () => Promise<void>;
  llm: { configured: boolean; model: string };
}

const WorkspaceContext = createContext<Ctx | null>(null);

export function useWs(): Ctx {
  const c = useContext(WorkspaceContext);
  if (!c) throw new Error("useWs outside provider");
  return c;
}

export function triggerResetsFrom(events: LedgerEvent[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const e of events) if (e.type === "trigger.reset") out[e.payload.ruleId] = e.payload.resetAfterPeriod;
  return out;
}

export function WorkspaceProvider({ initial, children, toast }: { initial: Workspace; children: ReactNode; toast: Ctx["toast"] }) {
  const [ws, setWs] = useState<Workspace>(initial);
  const [events, setEvents] = useState<LedgerEvent[]>([]);
  const [lockInSim, setLockInSim] = useState(false);
  const [saveState, setSaveState] = useState<Ctx["saveState"]>("idle");
  const [saveError, setSaveError] = useState<string | null>(null);
  const [pendingRationale, setPendingRationale] = useState<{ changes: GovernedChange[] } | null>(null);
  const [llm, setLlm] = useState({ configured: false, model: "" });
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latest = useRef(ws);
  latest.current = ws;

  const refreshEvents = useCallback(async () => {
    setEvents(await api.events(initial.id));
  }, [initial.id]);

  useEffect(() => {
    setWs(initial);
    refreshEvents();
    api.health().then((h) => setLlm({ configured: h.llmConfigured, model: h.model })).catch(() => undefined);
  }, [initial, refreshEvents]);

  const persist = useCallback(
    async (rationale?: string) => {
      setSaveState("saving");
      try {
        const r = await api.save(latest.current, rationale);
        setSaveState("idle");
        setSaveError(null);
        setPendingRationale(null);
        if (r.fired.length) r.fired.forEach((f) => toast(`TRIGGER FIRED: ${f.payload.ruleName} (${f.payload.firedAtPeriod})`, "fired"));
        if (r.fired.length || r.auditedChanges) refreshEvents();
      } catch (e) {
        if (e instanceof ApiError && e.status === 409 && e.body?.error === "RATIONALE_REQUIRED") {
          setPendingRationale({ changes: e.body.changes });
          setSaveState("pending");
          return;
        }
        setSaveState("error");
        const msg = e instanceof ApiError ? (e.body?.errors ?? [e.message]).join("; ") : String(e);
        setSaveError(msg);
        toast(`Save rejected: ${msg}`, "error");
      }
    },
    [refreshEvents, toast],
  );

  const update = useCallback(
    (fn: (draft: Workspace) => void) => {
      setWs((prev) => {
        const draft = structuredClone(prev);
        fn(draft);
        latest.current = draft;
        return draft;
      });
      setSaveState("pending");
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => persist(), 500);
    },
    [persist],
  );

  const reload = useCallback(async () => {
    const fresh = await api.get(initial.id);
    latest.current = fresh;
    setWs(fresh);
    setSaveState("idle");
    setSaveError(null);
    await refreshEvents();
  }, [initial.id, refreshEvents]);

  const resets = useMemo(() => triggerResetsFrom(events), [events]);
  const analysis = useMemo(() => analyzeWorkspace(ws, { lockInSimulation: lockInSim, triggerResets: resets }), [ws, lockInSim, resets]);

  const value: Ctx = {
    ws,
    analysis,
    events,
    lockInSim,
    setLockInSim,
    update,
    saveState,
    saveError,
    refreshEvents,
    reload,
    toast,
    pendingRationale,
    confirmRationale: (r) => persist(r),
    cancelRationale: async () => {
      setPendingRationale(null);
      await reload();
      toast("Governed change discarded — reverted to last saved state");
    },
    llm,
  };
  return <WorkspaceContext.Provider value={value}>{children}</WorkspaceContext.Provider>;
}

let seq = 0;
export function newId(prefix: string, existing: { id: string }[]): string {
  let n = existing.length + 1;
  const ids = new Set(existing.map((e) => e.id));
  while (ids.has(`${prefix}-${n}`)) n++;
  seq++;
  return `${prefix}-${n}`;
}
