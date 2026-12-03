// Minimal RFC-4180 CSV parser + typed importers.
import type { RevenueEngine, SignpostReading } from "./types";

export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"' && text[i + 1] === '"') {
        field += '"';
        i++;
      } else if (c === '"') q = false;
      else field += c;
    } else if (c === '"') q = true;
    else if (c === ",") {
      row.push(field);
      field = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(field);
      field = "";
      if (row.some((x) => x.trim() !== "")) rows.push(row);
      row = [];
    } else field += c;
  }
  row.push(field);
  if (row.some((x) => x.trim() !== "")) rows.push(row);
  return rows;
}

function toObjects(text: string): Record<string, string>[] {
  const [head, ...rest] = parseCsv(text);
  if (!head) return [];
  const keys = head.map((h) => h.trim());
  return rest.map((r) => Object.fromEntries(keys.map((k, i) => [k, (r[i] ?? "").trim()])));
}

export interface ImportResult<T> {
  rows: T[];
  errors: string[];
}

const PERIOD = /^\d{4}-(0[1-9]|1[0-2])$/;

/** Columns: signpostId, period (YYYY-MM), value */
export function importReadingsCsv(text: string, validSignpostIds: string[], now = new Date().toISOString()): ImportResult<SignpostReading> {
  const errors: string[] = [];
  const rows: SignpostReading[] = [];
  toObjects(text).forEach((o, i) => {
    const line = i + 2;
    const value = Number(o.value);
    if (!validSignpostIds.includes(o.signpostId)) errors.push(`Line ${line}: unknown signpostId "${o.signpostId}"`);
    else if (!PERIOD.test(o.period)) errors.push(`Line ${line}: period must be YYYY-MM, got "${o.period}"`);
    else if (o.value === "" || !Number.isFinite(value)) errors.push(`Line ${line}: value is not a number`);
    else rows.push({ signpostId: o.signpostId, period: o.period, value, source: "csv", recordedAt: now });
  });
  return { rows, errors };
}

const ENGINE_NUMERIC: (keyof RevenueEngine)[] = [
  "topOfFunnel",
  "conversionRate",
  "revenuePerCustomerMonthly",
  "grossMargin",
  "monthlyChurn",
  "acquisitionSpendMonthly",
  "fixedOverheadMonthly",
  "activeCustomers",
  "nrr",
];

/** Columns: id,name,model,topOfFunnel,conversionRate,revenuePerCustomerMonthly,grossMargin,monthlyChurn,acquisitionSpendMonthly,fixedOverheadMonthly,activeCustomers,nrr */
export function importEnginesCsv(text: string): ImportResult<RevenueEngine> {
  const errors: string[] = [];
  const rows: RevenueEngine[] = [];
  toObjects(text).forEach((o, i) => {
    const line = i + 2;
    if (!o.id || !o.name) return errors.push(`Line ${line}: id and name are required`);
    const e: any = { id: o.id, name: o.name, model: o.model === "transactional" ? "transactional" : "subscription" };
    for (const k of ENGINE_NUMERIC) {
      const v = Number(o[k as string]);
      if (o[k as string] === undefined || o[k as string] === "" || !Number.isFinite(v)) {
        errors.push(`Line ${line}: ${String(k)} missing or not numeric`);
        return;
      }
      e[k] = v;
    }
    for (const k of ["conversionRate", "grossMargin", "monthlyChurn"]) {
      if (e[k] < 0 || e[k] > 1) return errors.push(`Line ${line}: ${k} must be a fraction between 0 and 1`);
    }
    rows.push(e as RevenueEngine);
  });
  return { rows, errors };
}

export function readingsToCsv(readings: SignpostReading[]): string {
  return ["signpostId,period,value,source,recordedAt", ...readings.map((r) => `${r.signpostId},${r.period},${r.value},${r.source},${r.recordedAt}`)].join("\n");
}
