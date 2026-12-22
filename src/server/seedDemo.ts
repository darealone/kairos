import { demoWorkspace } from "../engine/seed";
import { appendEvent, listWorkspaces, putWorkspace, type DB } from "./db";
import { syncTriggerEvents } from "./sync";

const nowIso = () => new Date().toISOString();

export function ensureDemo(db: DB) {
  if (listWorkspaces(db).length === 0) {
    const ws = demoWorkspace();
    ws.updatedAt = nowIso();
    putWorkspace(db, ws);
    appendEvent(db, ws.id, "audit.change", "system", { rationale: "Demo workspace seeded", changes: [] });
    appendEvent(db, ws.id, "dissent.signal", "Analyst · Growth", {
      summary: "Organic demo bookings are holding only because SDRs are re-working old MQLs; fresh organic intent is falling faster than the dashboard shows.",
      evidence: "CRM source report Sep–Nov: share of demos from >90-day-old leads rose from 12% to 31%.",
      linkedIds: ["SP-CTD", "A-2", "SP-ARR"],
      severity: 4,
    });
    const s2 = appendEvent(db, ws.id, "dissent.signal", "CSM lead · Enterprise", {
      summary: "Three top-20 accounts asked about reducing seats at renewal after rolling out internal AI copilots.",
      evidence: "Renewal call notes (accounts redacted), Oct 2026.",
      linkedIds: ["A-4", "SP-USAGE", "E-ENT"],
      severity: 3,
    });
    appendEvent(db, ws.id, "dissent.resolution", "CRO", { signalId: s2.id, status: "DEFERRED", rationale: "Revisit after Q1 renewals; NRR still above plan." });
    syncTriggerEvents(db, ws);
  }
}
