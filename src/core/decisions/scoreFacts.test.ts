import { describe, expect, it } from "vitest";
import { type RunScoreFacts, scoreFacts } from "./scoreFacts";

describe("the approved run-score facts", () => {
  it("hands only the allowed record facts and excludes spending facts", () => {
    const base: RunScoreFacts = {
      closeReason: "merged",
      corrections: 1,
      freshTries: 0,
      escalations: 0,
      reviewVerdicts: "passed",
      reviewRounds: 1,
      checkRepairRounds: 0,
      workingMs: 1800000,
      medianWorkingMs: 2400000,
      lessons: "Keep the fixture isolated.",
    };
    const state = scoreFacts({
      ...base,
      cost: 50,
      tokens: 10000,
      modelSize: "large",
    } as RunScoreFacts);
    expect(state.facts).toEqual(base);
    expect(JSON.stringify(state)).not.toMatch(/cost|token|model.?size/i);
  });

  it("omits report lines that name excluded spending facts", () => {
    const base: RunScoreFacts = {
      closeReason: "answered",
      corrections: 0,
      freshTries: 0,
      escalations: 0,
      reviewVerdicts: null,
      reviewRounds: 0,
      checkRepairRounds: 0,
      workingMs: 300000,
      medianWorkingMs: null,
      lessons: null,
    };
    for (const word of [
      "cost",
      "costs",
      "costUsd",
      "token",
      "tokens",
      "inputTokens",
      "model size",
      "MODEL_SIZE",
    ]) {
      const state = scoreFacts({ ...base, lessons: `Lessons: avoid reporting ${word}.` });
      expect(state.facts.lessons).toBeNull();
      expect(JSON.stringify(state)).not.toMatch(/cost|token|model.?size/i);
    }
  });
});
