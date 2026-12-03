import type { Server } from "node:http";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp, ensureDemo } from "../src/server/app";
import { openDb } from "../src/server/db";

let server: Server;
let base = "";
const db = openDb(":memory:");

beforeAll(async () => {
  ensureDemo(db);
  server = createApp(db).listen(0);
  await new Promise((r) => server.once("listening", r));
  const addr = server.address() as { port: number };
  base = `http://127.0.0.1:${addr.port}`;
});
afterAll(() => server.close());

const j = async (path: string, init?: RequestInit & { json?: unknown }) => {
  const res = await fetch(base + path, { ...init, headers: { "content-type": "application/json", "x-dapp-actor": "test", ...(init?.headers ?? {}) }, body: init?.json !== undefined ? JSON.stringify(init.json) : init?.body });
  return { status: res.status, body: await res.json().catch(() => null) };
};

describe("API", () => {
  it("seeds the demo workspace and records the already-fired trigger once", async () => {
    const list = await j("/api/workspaces");
    expect(list.body[0].id).toBe("demo-northwind");
    const fired = await j("/api/workspaces/demo-northwind/events?type=trigger.fired");
    expect(fired.body.length).toBe(1);
    expect(fired.body[0].payload.ruleId).toBe("T-CTD");
  });

  it("requires a rationale for governed changes and logs it", async () => {
    const ws = (await j("/api/workspaces/demo-northwind")).body;
    ws.triggers[1].threshold = 73;
    const noWhy = await j("/api/workspaces/demo-northwind", { method: "PUT", json: { workspace: ws } });
    expect(noWhy.status).toBe(409);
    expect(noWhy.body.changes[0].path).toBe("triggers.T-USAGE.threshold");
    const ok = await j("/api/workspaces/demo-northwind", { method: "PUT", json: { workspace: ws, rationale: "Board lowered seat-activity tolerance" } });
    expect(ok.status).toBe(200);
    const audit = await j("/api/workspaces/demo-northwind/events?type=audit.change");
    expect(audit.body.at(-1).payload.rationale).toBe("Board lowered seat-activity tolerance");
    expect(audit.body.at(-1).actor).toBe("test");
  });

  it("ungoverned edits save without a rationale; invalid data is rejected", async () => {
    const ws = (await j("/api/workspaces/demo-northwind")).body;
    ws.engines[0].topOfFunnel = 150000;
    expect((await j("/api/workspaces/demo-northwind", { method: "PUT", json: { workspace: ws } })).status).toBe(200);
    ws.engines[0].conversionRate = 3;
    const bad = await j("/api/workspaces/demo-northwind", { method: "PUT", json: { workspace: ws } });
    expect(bad.status).toBe(400);
    expect(bad.body.errors[0]).toMatch(/conversionRate/);
  });

  it("webhook ingestion authenticates, fires triggers exactly once, and stays idempotent", async () => {
    const ws = (await j("/api/workspaces/demo-northwind")).body;
    const denied = await j("/api/ingest/demo-northwind", { method: "POST", json: { signpostId: "SP-PAYBACK", period: "2026-12", value: 11 } });
    expect(denied.status).toBe(401);
    const h = { "x-dapp-token": ws.webhookToken };
    const r1 = await j("/api/ingest/demo-northwind", { method: "POST", headers: h, json: { readings: [{ signpostId: "SP-PAYBACK", period: "2026-12", value: 10.6 }, { signpostId: "NOPE", period: "2026-12", value: 1 }] } });
    expect(r1.body.accepted).toBe(1);
    expect(r1.body.rejected.length).toBe(1);
    expect(r1.body.fired.length).toBe(0); // 1 of 2 consecutive periods → ARMED
    const r2 = await j("/api/ingest/demo-northwind", { method: "POST", headers: h, json: [{ signpostId: "SP-PAYBACK", period: "2027-01", value: 11.2 }] });
    expect(r2.body.fired.length).toBe(1);
    expect(r2.body.fired[0].payload.ruleId).toBe("T-PAYBACK");
    const r3 = await j("/api/ingest/demo-northwind", { method: "POST", headers: h, json: [{ signpostId: "SP-PAYBACK", period: "2027-02", value: 11.5 }] });
    expect(r3.body.fired.length).toBe(0);
  });

  it("the event ledger is append-only at the database level", () => {
    expect(() => db.exec("DELETE FROM events")).toThrow(/append-only/);
    expect(() => db.exec("UPDATE events SET actor = 'x'")).toThrow(/append-only/);
  });

  it("checklist steps and dissent resolutions must reference existing events", async () => {
    const bad = await j("/api/workspaces/demo-northwind/events", { method: "POST", json: { type: "checklist.step", payload: { fireEventId: 99999, stepId: "c1", done: true } } });
    expect(bad.status).toBe(400);
    const fired = (await j("/api/workspaces/demo-northwind/events?type=trigger.fired")).body[0];
    const ok = await j("/api/workspaces/demo-northwind/events", { method: "POST", json: { type: "checklist.step", payload: { fireEventId: fired.id, stepId: "c1", done: true } } });
    expect(ok.status).toBe(201);
  });

  it("LLM endpoints report LLM_NOT_CONFIGURED without a key", async () => {
    const prev = process.env.ANTHROPIC_API_KEY;
    delete process.env.ANTHROPIC_API_KEY;
    const r = await j("/api/workspaces/demo-northwind/redteam", { method: "POST", json: {} });
    expect(r.status).toBe(503);
    expect(r.body.error).toBe("LLM_NOT_CONFIGURED");
    if (prev) process.env.ANTHROPIC_API_KEY = prev;
  });

  it("exports a brief and snapshots", async () => {
    const res = await fetch(`${base}/api/workspaces/demo-northwind/brief?stress=1`);
    const md = await res.text();
    expect(md).toContain("# Executive Decision Brief");
    expect(md).toContain("Deep-uncertainty stress test");
    const snap = await j("/api/workspaces/demo-northwind/snapshots", { method: "POST", json: { label: "Q4 board" } });
    expect(snap.status).toBe(201);
    const got = await j(`/api/workspaces/demo-northwind/snapshots/${snap.body.id}`);
    expect(got.body.id).toBe("demo-northwind");
  });
});
