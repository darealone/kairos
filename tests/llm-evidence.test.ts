import { describe, expect, it } from "vitest";
import { demoWorkspace } from "../src/engine/seed";
import { enforceCitations } from "../src/server/llm";

const base = { category: "other" as const, attack: "x", quotedEvidence: [], recommendedTest: "x", status: "SUPPORTED" as const, missingData: [] as string[] };

describe("LLM evidence gate", () => {
  it("rejects uncited / fabricated-only critiques, strips unknown IDs, ranks by severity", () => {
    const ws = demoWorkspace();
    const r = enforceCitations(ws, [
      { ...base, title: "no cites", severity: 5, citedIds: [] },
      { ...base, title: "fake only", severity: 5, citedIds: ["E-MADEUP", "SP-NOPE"] },
      { ...base, title: "mixed", severity: 2, citedIds: ["E-ORG", "X-FAKE"] },
      { ...base, title: "valid", severity: 4, citedIds: ["T-CTD", "ST-1"] },
    ] as any);
    expect(r.rejected.map((x) => x.title)).toEqual(["no cites", "fake only"]);
    expect(r.critiques.map((x) => x.title)).toEqual(["valid", "mixed"]);
    const mixed = r.critiques.find((x) => x.title === "mixed")!;
    expect(mixed.citedIds).toEqual(["E-ORG"]);
    expect(mixed.missingData.join(" ")).toContain("X-FAKE");
  });
});
