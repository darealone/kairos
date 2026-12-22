import { describe, expect, it, vi } from "vitest";

// Same swap the demo build makes: the server's storage module becomes the in-memory one.
vi.mock("../src/server/db", () => import("../src/client/demo/memoryDb"));
const { handle } = await import("../src/client/demo/backend");
const call = (method: string, path: string, body?: unknown) => handle(method, `/api/workspaces${path}`, body, "tester");

describe("static demo backend", () => {
  it("seeds the demo workspace with one fired trigger", () => {
    expect(call("GET", "").body.map((w: any) => w.id)).toEqual(["demo-northwind"]);
    const fired = call("GET", "/demo-northwind/events?type=trigger.fired").body;
    expect(fired.map((e: any) => e.payload.ruleId)).toEqual(["T-CTD"]);
  });
  it("requires a rationale for governed changes, then logs them", () => {
    const ws = call("GET", "/demo-northwind").body;
    ws.floors.maxPaybackMonths = 10;
    expect(call("PUT", "/demo-northwind", { workspace: ws }).status).toBe(409);
    expect(call("GET", "/demo-northwind").body.floors.maxPaybackMonths).toBe(12);
    const r = call("PUT", "/demo-northwind", { workspace: ws, rationale: "tighter cash" });
    expect([r.status, r.body.auditedChanges]).toEqual([200, 1]);
  });
  it("accepts readings, snapshots, briefs and new workspaces", () => {
    const r = call("POST", "/demo-northwind/readings", { source: "manual", readings: [{ signpostId: "SP-CTD", period: "2026-12", value: 1.4 }, { signpostId: "nope", period: "2026-12", value: 1 }] });
    expect([r.body.accepted, r.body.rejected.length]).toEqual([1, 1]);
    const snap = call("POST", "/demo-northwind/snapshots", { label: "s" }).body;
    expect(call("GET", `/demo-northwind/snapshots/${snap.id}`).body.id).toBe("demo-northwind");
    expect(call("GET", "/demo-northwind/brief?format=md&lockin=0").body).toContain("Northwind");
    expect(call("POST", "", { mode: "demo" }).status).toBe(201);
    expect(call("POST", "/demo-northwind/redteam", {}).status).toBe(503);
  });
});
