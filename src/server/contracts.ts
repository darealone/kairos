// Request validation shared by the Express API and the static demo backend.
import { z } from "zod";
import { integrityErrors, ReadingInput, WorkspaceSchema } from "../engine/schema";
import type { Workspace } from "../engine/types";

export function validate(ws: unknown): { ok: true; ws: Workspace } | { ok: false; errors: string[] } {
  const r = WorkspaceSchema.safeParse(ws);
  if (!r.success) return { ok: false, errors: r.error.issues.slice(0, 30).map((i) => `${i.path.join(".")}: ${i.message}`) };
  const errs = integrityErrors(r.data);
  if (errs.length) return { ok: false, errors: errs };
  return { ok: true, ws: r.data as Workspace };
}

export const BlankSetupBody = z.object({ name: z.string().min(1), industry: z.string(), currency: z.string().length(3), asOfPeriod: z.string().regex(/^\d{4}-\d{2}$/), cashOnHand: z.number(), corporateOverheadMonthly: z.number().min(0), minimumCashFloor: z.number(), engineName: z.string() });

export const ReadingsBody = z.object({ readings: z.array(ReadingInput).min(1).max(5000), source: z.enum(["manual", "csv"]).default("manual") });

export const ClientEvent = z.discriminatedUnion("type", [
  z.object({ type: z.literal("dissent.signal"), payload: z.object({ summary: z.string().min(5), evidence: z.string(), linkedIds: z.array(z.string()), severity: z.number().int().min(1).max(5) }) }),
  z.object({ type: z.literal("dissent.resolution"), payload: z.object({ signalId: z.number().int(), status: z.enum(["ACTED", "DEFERRED", "DISMISSED"]), rationale: z.string().min(5) }) }),
  z.object({ type: z.literal("checklist.step"), payload: z.object({ fireEventId: z.number().int(), stepId: z.string(), done: z.boolean(), note: z.string().optional() }) }),
  z.object({ type: z.literal("trigger.reset"), payload: z.object({ ruleId: z.string(), resetAfterPeriod: z.string().regex(/^\d{4}-\d{2}$/), rationale: z.string().min(5) }) }),
]);
