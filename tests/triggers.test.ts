import { describe, expect, it } from "vitest";
import { evaluateTrigger, normalizeSeries } from "../src/engine/triggers";
import type { SignpostReading, TriggerRule } from "../src/engine/types";

const rule: TriggerRule = {
  id: "T",
  name: "test",
  signpostId: "S",
  operator: "<",
  threshold: 10,
  consecutivePeriods: 3,
  hysteresis: 0,
  contingencyBudget: 0,
  owner: "x",
  checklist: [],
  enabled: true,
};

function rs(values: number[]): SignpostReading[] {
  return values.map((v, i) => ({ signpostId: "S", period: `2026-${String(i + 1).padStart(2, "0")}`, value: v, source: "manual", recordedAt: "2026-01-01T00:00:00Z" }));
}

describe("consecutive-period logic", () => {
  it("arms on first breach and fires only after N consecutive", () => {
    const e = evaluateTrigger(rule, rs([12, 9, 9]));
    expect(e.state).toBe("ARMED");
    expect(e.streak).toBe(2);
    const f = evaluateTrigger(rule, rs([12, 9, 9, 9]));
    expect(f.state).toBe("FIRED");
    expect(f.firedAtPeriod).toBe("2026-04");
  });

  it("a clean reading resets the streak", () => {
    const e = evaluateTrigger(rule, rs([9, 9, 11, 9, 9]));
    expect(e.state).toBe("ARMED");
    expect(e.streak).toBe(2);
  });

  it("FIRED is latched even if the signpost recovers", () => {
    const e = evaluateTrigger(rule, rs([9, 9, 9, 15, 15]));
    expect(e.state).toBe("FIRED");
    expect(e.firedAtPeriod).toBe("2026-03");
  });

  it("human reset ignores readings up to the reset period", () => {
    const e = evaluateTrigger(rule, rs([9, 9, 9, 15, 15]), "2026-03");
    expect(e.state).toBe("NOMINAL");
  });

  it("supports >, >=, <= operators", () => {
    expect(evaluateTrigger({ ...rule, operator: ">", consecutivePeriods: 1 }, rs([11])).state).toBe("FIRED");
    expect(evaluateTrigger({ ...rule, operator: ">=", consecutivePeriods: 1 }, rs([10])).state).toBe("FIRED");
    expect(evaluateTrigger({ ...rule, operator: "<=", consecutivePeriods: 1 }, rs([10])).state).toBe("FIRED");
    expect(evaluateTrigger({ ...rule, operator: "<", consecutivePeriods: 1 }, rs([10])).state).toBe("NOMINAL");
  });

  it("disabled and empty rules", () => {
    expect(evaluateTrigger({ ...rule, enabled: false }, rs([1, 1, 1])).state).toBe("DISABLED");
    expect(evaluateTrigger(rule, []).state).toBe("NO_DATA");
  });
});

describe("hysteresis prevents flapping", () => {
  // Signpost oscillating tightly around the threshold.
  const noisy = [9.9, 10.1, 9.9, 10.1, 9.9, 10.1];

  it("without hysteresis the state flaps between ARMED and NOMINAL", () => {
    const e = evaluateTrigger({ ...rule, consecutivePeriods: 10 }, rs(noisy));
    const states = e.history.map((h) => h.state);
    expect(states).toEqual(["ARMED", "NOMINAL", "ARMED", "NOMINAL", "ARMED", "NOMINAL"]);
  });

  it("with a hysteresis band the state holds ARMED and the streak accumulates in the dead band", () => {
    const e = evaluateTrigger({ ...rule, consecutivePeriods: 10, hysteresis: 0.5 }, rs(noisy));
    const states = e.history.map((h) => h.state);
    expect(states.every((s) => s === "ARMED")).toBe(true);
    expect(e.streak).toBe(3); // breaches counted, dead-band readings held (not reset)
  });

  it("a reading that clears the band resets to NOMINAL", () => {
    const e = evaluateTrigger({ ...rule, consecutivePeriods: 10, hysteresis: 0.5 }, rs([9.9, 10.2, 10.6]));
    expect(e.history.map((h) => h.state)).toEqual(["ARMED", "ARMED", "NOMINAL"]);
    expect(e.streak).toBe(0);
  });

  it("hysteresis can still reach FIRED through dead-band noise", () => {
    const e = evaluateTrigger({ ...rule, consecutivePeriods: 3, hysteresis: 0.5 }, rs([9.9, 10.1, 9.9, 10.1, 9.9]));
    expect(e.state).toBe("FIRED");
    expect(e.firedAtPeriod).toBe("2026-05");
  });
});

describe("series normalization", () => {
  it("keeps the latest recorded reading per period and sorts by period", () => {
    const series = normalizeSeries(
      [
        { signpostId: "S", period: "2026-02", value: 1, source: "manual", recordedAt: "2026-02-01" },
        { signpostId: "S", period: "2026-01", value: 5, source: "manual", recordedAt: "2026-01-01" },
        { signpostId: "S", period: "2026-02", value: 2, source: "webhook", recordedAt: "2026-02-05" },
        { signpostId: "X", period: "2026-01", value: 9, source: "manual", recordedAt: "2026-01-01" },
      ],
      "S",
    );
    expect(series.map((r) => [r.period, r.value])).toEqual([
      ["2026-01", 5],
      ["2026-02", 2],
    ]);
  });
});
