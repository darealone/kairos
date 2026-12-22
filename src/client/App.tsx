import { useCallback, useEffect, useState } from "react";
import type { Workspace } from "../engine/types";
import { api, getActor, IS_DEMO, setActor } from "./api";
import { LangToggle, useI18n } from "./i18n";
import { useWs, WorkspaceProvider } from "./store";
import { Badge, Btn, Field, Modal } from "./ui";
import { BaselineView } from "./views/Baseline";
import { ExplainerView } from "./views/Explainer";
import { GovernanceView } from "./views/Governance";
import { LockInView } from "./views/LockIn";
import { OverviewView } from "./views/Overview";
import { PathwaysView } from "./views/Pathways";
import { SetupWizard } from "./views/Setup";
import { SignpostsView } from "./views/Signposts";
import { StressView } from "./views/Stress";
import { TippingView } from "./views/Tipping";

const NAV = [
  { id: "explainer", label: "How KAIROS works", n: "▶" },
  { id: "overview", label: "Cockpit", n: "00" },
  { id: "baseline", label: "Baseline & Assumptions", n: "01" },
  { id: "tipping", label: "Tipping Points & Lead Time", n: "02" },
  { id: "pathways", label: "Pathways Metro Map", n: "03" },
  { id: "lockin", label: "Lock-In Auditor", n: "04" },
  { id: "signposts", label: "Signposts & Triggers", n: "05" },
  { id: "stress", label: "Stress Test & Values", n: "06" },
  { id: "governance", label: "Red Team & Ledger", n: "07" },
] as const;
type ViewId = (typeof NAV)[number]["id"];

interface Toast {
  id: number;
  msg: string;
  kind: "info" | "error" | "fired";
}

export function App() {
  const { t } = useI18n();
  const [list, setList] = useState<{ id: string; name: string }[]>([]);
  const [current, setCurrent] = useState<Workspace | null>(null);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [wizard, setWizard] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const toast = useCallback((msg: string, kind: Toast["kind"] = "info") => {
    const id = Date.now() + Math.random();
    setToasts((t) => [...t, { id, msg, kind }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), kind === "info" ? 3500 : 8000);
  }, []);

  const open = useCallback(async (id: string) => {
    setCurrent(await api.get(id));
    try {
      localStorage.setItem("dapp.ws", id);
    } catch {
      /* ignore */
    }
  }, []);

  const refreshList = useCallback(async () => {
    const l = await api.list();
    setList(l);
    return l;
  }, []);

  useEffect(() => {
    // The API may still be booting when the dev UI loads: retry briefly before reporting.
    const listWithRetry = async (tries = 10): Promise<{ id: string; name: string }[]> => {
      try {
        return await refreshList();
      } catch (e) {
        if (tries <= 1) throw e;
        await new Promise((r) => setTimeout(r, 800));
        return listWithRetry(tries - 1);
      }
    };
    listWithRetry()
      .then((l) => {
        let saved: string | null = null;
        try {
          saved = localStorage.getItem("dapp.ws");
        } catch {
          /* ignore */
        }
        const pick = l.find((x) => x.id === saved)?.id ?? l[0]?.id;
        if (pick) open(pick);
      })
      .catch((e) => setLoadError(e.message));
  }, [refreshList, open]);

  return (
    <>
      {loadError && <div className="p-6 text-breach" role="alert">{t.cannotReach(loadError)}</div>}
      {current ? (
        <WorkspaceProvider key={current.id} initial={current} toast={toast}>
          <Shell
            list={list}
            onOpen={open}
            onNew={() => setWizard(true)}
            onCreatedDemo={async () => {
              const ws = await api.create({ mode: "demo" });
              await refreshList();
              open(ws.id);
              toast(t.newDemo);
            }}
          />
        </WorkspaceProvider>
      ) : (
        !loadError && <div className="p-6 text-dim">{t.loading}</div>
      )}
      {wizard && (
        <SetupWizard
          onClose={() => setWizard(false)}
          onCreated={async (ws) => {
            setWizard(false);
            await refreshList();
            open(ws.id);
          }}
        />
      )}
      <div className="fixed right-4 bottom-4 left-4 z-[60] ml-auto flex max-w-[380px] flex-col gap-2">
        {toasts.map((t) => (
          <div
            key={t.id}
            role="status" className={`rounded-[10px] border px-4 py-2.5 text-[13px] shadow-xl ${t.kind === "fired" ? "border-breach bg-[#2b1c1c] text-breach font-semibold" : t.kind === "error" ? "border-breach/50 bg-surface text-breach" : "border-line bg-surface text-ink"}`}
          >
            {t.msg}
          </div>
        ))}
      </div>
    </>
  );
}

function Shell({ list, onOpen, onNew, onCreatedDemo }: { list: { id: string; name: string }[]; onOpen: (id: string) => void; onNew: () => void; onCreatedDemo: () => void }) {
  const { ws, analysis, saveState, lockInSim, setLockInSim, pendingRationale, confirmRationale, cancelRationale } = useWs();
  const { t } = useI18n();
  const [view, setView] = useState<ViewId>(() => {
    try {
      return (localStorage.getItem("dapp.view") as ViewId) || "explainer";
    } catch {
      return "explainer";
    }
  });
  const [actor, setActorState] = useState(getActor());
  const [navOpen, setNavOpen] = useState(false);
  const go = (v: ViewId) => {
    setView(v);
    setNavOpen(false);
    try {
      localStorage.setItem("dapp.view", v);
    } catch {
      /* ignore */
    }
  };
  const fired = analysis.triggers.filter((t) => t.state === "FIRED").length;
  const armed = analysis.triggers.filter((t) => t.state === "ARMED").length;
  const warn = analysis.leadTimes.filter((l) => ["LEAD_TIME_WARNING", "PAST_PONR", "BREACHED"].includes(l.status)).length;

  return (
    <div className="flex h-full">
      {navOpen && <div className="fixed inset-0 z-30 bg-[#000d11]/60 min-[900px]:hidden" onClick={() => setNavOpen(false)} />}
      <aside
        className={`fixed inset-y-0 left-0 z-40 flex w-[248px] shrink-0 flex-col border-r border-line bg-bg/95 backdrop-blur transition-transform min-[900px]:static min-[900px]:translate-x-0 min-[900px]:bg-surface/60 ${navOpen ? "translate-x-0" : "-translate-x-full"}`}
      >
        <div className="flex h-16 items-center gap-3 border-b border-line px-5">
          <Wordmark />
        </div>
        <nav aria-label={t.navLabel} className="flex-1 overflow-auto px-2 py-3">
          {NAV.map((n) => (
            <button
              key={n.id}
              onClick={() => go(n.id)}
              aria-current={view === n.id ? "page" : undefined}
              className={`mb-0.5 flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left text-[13px] transition ${view === n.id ? "bg-mint/10 font-semibold text-ink" : "text-dim hover:bg-surface-2 hover:text-ink"}`}
            >
              <span className={`num text-[11px] font-semibold ${view === n.id ? "text-mint" : "text-faint"}`}>{n.n}</span>
              <span className="flex-1">{t.nav[n.id]}</span>
              {n.id === "signposts" && fired > 0 && <Badge tone="breach">{fired}</Badge>}
              {n.id === "tipping" && warn > 0 && <Badge tone="warn">{warn}</Badge>}
            </button>
          ))}
        </nav>
        <div className="space-y-3 border-t border-line p-4">
          {IS_DEMO && <p className="text-[12px] leading-snug text-dim">{t.demoNote}</p>}
          <Field label={t.workspace}>
            <select value={ws.id} onChange={(e) => onOpen(e.target.value)}>
              {list.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.name}
                </option>
              ))}
            </select>
          </Field>
          <div className="flex flex-wrap gap-2">
            <Btn onClick={onNew}>{t.blankCompany}</Btn>
            <Btn onClick={onCreatedDemo} kind="ghost">
              {t.demoCopy}
            </Btn>
          </div>
          <Field label={t.actingAs}>
            <input
              value={actor}
              onChange={(e) => {
                setActorState(e.target.value);
                setActor(e.target.value || "operator");
              }}
            />
          </Field>
        </div>
      </aside>
      <main className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-20 flex min-h-16 flex-wrap items-center gap-x-4 gap-y-2 border-b border-line bg-bg/90 px-4 py-2 backdrop-blur sm:px-6">
          <button aria-label={t.openNav} aria-expanded={navOpen} onClick={() => setNavOpen(true)} className="rounded-lg border border-line-strong px-2 py-1 text-ink min-[900px]:hidden">
            ☰
          </button>
          <div className="min-w-0 flex-1">
            <div className="truncate text-[16px] font-bold tracking-tight">{ws.name}</div>
            <div className="num truncate text-[11px] text-faint">
              {ws.industry} · {t.asOf} {ws.asOfPeriod} · {t.horizon(ws.horizonQuarters)}
            </div>
          </div>
          <div className="order-last flex w-full flex-wrap items-center gap-2 sm:order-none sm:w-auto">
            {fired > 0 && <Badge tone="breach">{t.fired(fired)}</Badge>}
            {armed > 0 && <Badge tone="warn">{t.armed(armed)}</Badge>}
            {warn > 0 && <Badge tone="warn">{t.leadTime(warn)}</Badge>}
          </div>
          <LangToggle />
          <label className={`flex cursor-pointer items-center gap-2 rounded-lg border px-2.5 py-1 ${lockInSim ? "border-locked/60 bg-locked/10" : "border-line-strong"}`} title={t.lockInTitle}>
            <input type="checkbox" checked={lockInSim} onChange={(e) => setLockInSim(e.target.checked)} />
            <span className={`label text-[11px] ${lockInSim ? "text-locked" : "text-dim"}`}>
              {t.lockIn}
              <span className="hidden sm:inline">{t.lockInRest}</span>
            </span>
          </label>
          <span className="num hidden text-right text-[11px] uppercase text-faint sm:inline sm:w-[64px]" aria-live="polite">
            {saveState === "saving" ? t.saving : saveState === "pending" ? t.unsaved : saveState === "error" ? <span className="text-breach">{t.rejected}</span> : t.saved}
          </span>
        </header>
        <div className="flex-1 overflow-auto">
          <div className="mx-auto w-full max-w-[1400px] px-4 py-6 sm:px-6">
            {view === "explainer" && <ExplainerView go={go} />}
            {view === "overview" && <OverviewView go={go} />}
            {view === "baseline" && <BaselineView />}
            {view === "tipping" && <TippingView />}
            {view === "pathways" && <PathwaysView />}
            {view === "lockin" && <LockInView />}
            {view === "signposts" && <SignpostsView />}
            {view === "stress" && <StressView />}
            {view === "governance" && <GovernanceView />}
          </div>
        </div>
      </main>
      {pendingRationale && <RationaleModal changes={pendingRationale.changes} onConfirm={confirmRationale} onCancel={cancelRationale} />}
    </div>
  );
}

function RationaleModal({ changes, onConfirm, onCancel }: { changes: { label: string; before: unknown; after: unknown }[]; onConfirm: (r: string) => Promise<void>; onCancel: () => Promise<void> }) {
  const [text, setText] = useState("");
  const { t } = useI18n();
  return (
    <Modal title={t.rationaleTitle}>
      <p className="mb-3 text-[12px] text-dim">
        {t.rationaleIntro}
      </p>
      <table className="grid mb-3">
        <thead>
          <tr>
            <th>{t.field}</th>
            <th>{t.before}</th>
            <th>{t.after}</th>
          </tr>
        </thead>
        <tbody>
          {changes.map((c, i) => (
            <tr key={i}>
              <td>{c.label}</td>
              <td className="num text-dim">{JSON.stringify(c.before)}</td>
              <td className="num text-warn">{JSON.stringify(c.after)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <textarea className="w-full" rows={3} placeholder={t.rationalePlaceholder} value={text} onChange={(e) => setText(e.target.value)} autoFocus />
      <div className="mt-3 flex justify-end gap-2">
        <Btn kind="ghost" onClick={onCancel}>
          {t.discard}
        </Btn>
        <Btn kind="primary" disabled={text.trim().length < 5} onClick={() => onConfirm(text.trim())}>
          {t.logApply}
        </Btn>
      </div>
    </Modal>
  );
}

/** KAIROS wordmark: the decisive moment to act. Coral punctuates, per the Aether Hive guide. */
function Wordmark() {
  const { t } = useI18n();
  return (
    <div className="leading-tight">
      <div className="text-[18px] font-extrabold tracking-[-0.02em] text-ink">
        KAIROS<span className="text-breach">.</span>
      </div>
      <div className="label text-[10px] text-faint">{t.tagline}</div>
    </div>
  );
}
