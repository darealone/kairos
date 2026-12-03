import { describe, expect, it } from "vitest";
import { demoWorkspace } from "../src/engine/seed";
import { buildStory } from "../src/engine/story";

describe("explainer story model", () => {
  const ws = demoWorkspace();

  it("tells the demo story around the fired trigger, with live engine numbers", () => {
    const s = buildStory(ws);
    if (!s.ok) throw new Error(s.missing.join(","));
    expect(s.trigger.id).toBe("T-CTD");
    expect(s.triggerEval.state).toBe("FIRED");
    expect(s.station.id).toBe("ST-1");
    expect(s.observedDrift).toBeGreaterThan(0.02);
    expect(s.lead.monthsToAtp).toBeGreaterThan(s.lead.buildLeadMonths);
    expect(s.stationStatus).toBe("BLOCKED");
    expect(s.verdict.kind).toBe("DEAD_END");
  });

  it("scenario changes the result: reskilling reopens the exit, faster decay makes it too late", () => {
    const open = buildStory(ws, { driftFactor: 1, reopened: true, lockInSimulation: true });
    const fast = buildStory(ws, { driftFactor: 1.5, reopened: true, lockInSimulation: true });
    const slow = buildStory(ws, { driftFactor: 0.5, reopened: true, lockInSimulation: true });
    if (!open.ok || !fast.ok || !slow.ok) throw new Error("story missing");
    expect(open.stationStatus).toBe("AVAILABLE");
    expect(open.verdict.kind).toBe("EXECUTE");
    expect(fast.verdict.kind).toBe("TOO_LATE");
    expect(slow.lead.pointOfNoReturnMonths!).toBeGreaterThan(open.lead.pointOfNoReturnMonths!);
    // the live workspace is untouched
    expect(ws.reopeningActions.find((a) => a.id === "RA-3")!.done).toBe(false);
  });

  it("reports what is missing instead of guessing", () => {
    const s = buildStory({ ...ws, triggers: [] });
    expect(s.ok).toBe(false);
    const noReadings = buildStory({ ...ws, readings: [] });
    expect(noReadings.ok).toBe(false);
  });
});
