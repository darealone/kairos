import { describe, expect, it } from "vitest";
import { analyzeWorkspace } from "../src/engine/analyze";
import { buildBriefMarkdown } from "../src/engine/brief";
import { importEnginesCsv, importReadingsCsv, parseCsv } from "../src/engine/csv";
import { governedDiff } from "../src/engine/governance";
import { blockedStations, lockInScore } from "../src/engine/lockin";
import { analyzePathways } from "../src/engine/pathways";
import { demoWorkspace } from "../src/engine/seed";

describe("governance diff", () => {
  it("detects governed changes and ignores ungoverned ones", () => {
    const a = demoWorkspace();
    const b = structuredClone(a);
    b.engines[0].topOfFunnel = 1; // not governed
    expect(governedDiff(a, b)).toEqual([]);
    b.triggers[0].threshold = 1.2;
    b.valueWeights.survivability = 0.9;
    b.pathways.forEach((p) => (p.isPrimary = p.id === "PW-COMM"));
    const paths = governedDiff(a, b).map((c) => c.path);
    expect(paths).toContain("triggers.T-CTD.threshold");
    expect(paths).toContain("valueWeights.survivability");
    expect(paths).toContain("pathways.primary");
  });

  it("detects trigger creation and deletion", () => {
    const a = demoWorkspace();
    const b = structuredClone(a);
    b.triggers = b.triggers.slice(1);
    expect(governedDiff(a, b)[0].label).toMatch(/deleted/);
    expect(governedDiff(b, a)[0].label).toMatch(/created/);
  });
});

describe("lock-in scoring & blocking", () => {
  const ws = demoWorkspace();
  it("score follows the documented weighted formula", () => {
    const l = ws.lockIns.find((x) => x.id === "LI-BILL")!;
    const s = lockInScore(l, 10_000_000);
    // exitCost = min(450k, 22k·30=660k) = 450k; L = 450k/1M = 0.45; T = 10/12; D = 0.95; R = 30/36
    const expected = 100 * (0.3 * 0.45 + 0.25 * (10 / 12) + 0.3 * 0.95 + 0.15 * (30 / 36));
    expect(s.score).toBeCloseTo(expected, 10);
    expect(s.band).toBe("HIGH");
  });

  it("completed option-reopening action unblocks stations and halves the score", () => {
    expect(blockedStations(ws).map((b) => b.stationId)).toContain("ST-1");
    const w2 = structuredClone(ws);
    w2.reopeningActions.find((a) => a.id === "RA-3")!.done = true;
    expect(blockedStations(w2).map((b) => b.stationId)).not.toContain("ST-1");
    const l = w2.lockIns.find((x) => x.id === "LI-SKILL")!;
    expect(lockInScore(l, 1e7, w2.reopeningActions).score).toBeCloseTo(lockInScore(l, 1e7).score / 2, 10);
  });

  it("lock-in simulation turns the primary line into a dead end", () => {
    expect(analyzePathways(ws, false).deadEndPathwayIds).not.toContain("PW-ORG");
    const locked = analyzePathways(ws, true);
    expect(locked.deadEndPathwayIds).toContain("PW-ORG");
    expect(locked.stations["ST-1"].status).toBe("BLOCKED");
    expect(locked.routes.every((r) => r.pathwayIds.length === 1)).toBe(true);
  });
});

describe("CSV import", () => {
  it("parses quoted fields", () => {
    expect(parseCsv('a,b\n"x, y","he said ""hi"""\n')).toEqual([
      ["a", "b"],
      ["x, y", 'he said "hi"'],
    ]);
  });
  it("validates readings", () => {
    const r = importReadingsCsv("signpostId,period,value\nS1,2026-01,3.5\nS2,2026-01,1\nS1,2026-13,1\nS1,2026-02,abc", ["S1"]);
    expect(r.rows.length).toBe(1);
    expect(r.errors.length).toBe(3);
  });
  it("validates engines", () => {
    const head = "id,name,model,topOfFunnel,conversionRate,revenuePerCustomerMonthly,grossMargin,monthlyChurn,acquisitionSpendMonthly,fixedOverheadMonthly,activeCustomers,nrr";
    const r = importEnginesCsv(`${head}\nE1,Web,subscription,1000,0.02,100,0.8,0.02,5000,1000,50,1\nE2,Bad,subscription,1000,2,100,0.8,0.02,5000,1000,50,1`);
    expect(r.rows.map((e) => e.id)).toEqual(["E1"]);
    expect(r.errors[0]).toMatch(/conversionRate/);
  });
});

describe("brief export", () => {
  it("renders every section from computed state", () => {
    const ws = demoWorkspace();
    const md = buildBriefMarkdown({ ws, analysis: analyzeWorkspace(ws), events: [], generatedAt: "2026-12-03" });
    for (const h of ["## 1. Position", "## 2. Active tipping points", "## 4. Signpost health", "## 5. Lock-in risk", "## 8. Decisions required"]) expect(md).toContain(h);
    expect(md).toContain("Organic yield decay");
    expect(md).toMatch(/\*\*FIRED\*\*/);
  });
});
