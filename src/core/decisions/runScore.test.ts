import { scoringRubricSchema } from "@shared/encephalonScoring";
import { describe, expect, it } from "vitest";
import { askRunScore } from "./runScore";

const rubric = scoringRubricSchema.parse({
  parts: [
    {
      id: "outcome",
      name: "Outcome",
      maximum: 3,
      full: "Delivered",
      half: "Partial",
      zero: "Failed",
    },
    {
      id: "effort",
      name: "Your effort",
      maximum: 2,
      full: "No corrections",
      half: "One correction",
      zero: "Several corrections",
    },
    {
      id: "quality",
      name: "Quality",
      maximum: 2,
      full: "No repairs",
      half: "One repair",
      zero: "Several repairs",
    },
    {
      id: "speed",
      name: "Speed",
      maximum: 2,
      full: "At median",
      half: "Near median",
      zero: "Slow",
    },
    {
      id: "lessons",
      name: "Lessons",
      maximum: 1,
      full: "Reusable",
      half: "Not applicable",
      zero: "None",
    },
  ],
});
const facts = {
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
const values = { outcome: "3", effort: "2", quality: "1", speed: "1", lessons: "1" };

describe("the approved bounded run-score question", () => {
  it("converts five valid answers from one scorer into the recorded score", async () => {
    const result = await askRunScore({
      rubric,
      rubricHash: "a".repeat(64),
      builder: { provider: "openai-codex", model: "gpt" },
      facts,
      ask: async (state, questions) => {
        expect(state.facts).toEqual(facts);
        expect(Object.keys(questions)).toEqual([
          "outcome",
          "effort",
          "quality",
          "speed",
          "lessons",
        ]);
        return Object.fromEntries(
          Object.entries(values).map(([id, value]) => [
            id,
            { value, outcome: "answered", source: "anthropic-claude/claude", version: "test" },
          ]),
        );
      },
    });
    expect(result).toMatchObject({
      total: 8,
      parts: { outcome: 3, effort: 2, quality: 1, speed: 1, lessons: 1 },
      scorer: { provider: "anthropic-claude", model: "claude" },
    });
  });

  it("refuses an unanswered or out-of-range part", async () => {
    for (const bad of ["4", "unclear", "1.5"]) {
      const result = await askRunScore({
        rubric,
        rubricHash: "a".repeat(64),
        builder: { provider: "openai-codex", model: "gpt" },
        facts,
        ask: async () =>
          Object.fromEntries(
            Object.entries({ ...values, outcome: bad }).map(([id, value]) => [
              id,
              { value, outcome: "answered", source: "anthropic-claude/claude", version: "test" },
            ]),
          ),
      });
      expect(result).toBeUndefined();
    }
  });

  it("refuses parts answered by two different scorers", async () => {
    const result = await askRunScore({
      rubric,
      rubricHash: "a".repeat(64),
      builder: { provider: "openai-codex", model: "gpt" },
      facts,
      ask: async () =>
        Object.fromEntries(
          Object.entries(values).map(([id, value]) => [
            id,
            {
              value,
              outcome: "answered",
              source: id === "lessons" ? "xai/grok" : "anthropic-claude/claude",
              version: "test",
            },
          ]),
        ),
    });
    expect(result).toBeUndefined();
  });
});
