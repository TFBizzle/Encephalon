import { describe, expect, it } from "vitest";
import { scoreParts, scoringRubricSchema } from "./encephalonScoring";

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
      full: "Reusable lesson",
      half: "Not applicable",
      zero: "No lesson",
    },
  ],
});

describe("the approved run-score rubric", () => {
  it("accepts every whole-number combination within the rubric and adds its parts", () => {
    for (let outcome = 0; outcome <= 3; outcome++)
      for (let effort = 0; effort <= 2; effort++)
        for (let quality = 0; quality <= 2; quality++)
          for (let speed = 0; speed <= 2; speed++)
            for (let lessons = 0; lessons <= 1; lessons++) {
              const parts = { outcome, effort, quality, speed, lessons };
              expect(scoreParts(rubric, parts)).toEqual({
                parts,
                total: outcome + effort + quality + speed + lessons,
              });
            }
  });

  it("refuses missing, extra, fractional and out-of-range parts", () => {
    const valid = { outcome: 3, effort: 2, quality: 2, speed: 2, lessons: 1 };
    for (const part of rubric.parts) {
      for (const value of [-1, part.maximum + 1, 0.5, null, "1"]) {
        expect(scoreParts(rubric, { ...valid, [part.id]: value })).toBeUndefined();
      }
      const missing: Record<string, unknown> = { ...valid };
      delete missing[part.id];
      expect(scoreParts(rubric, missing)).toBeUndefined();
    }
    expect(scoreParts(rubric, { ...valid, extra: 0 })).toBeUndefined();
  });

  it("rejects duplicate ids and maximums that do not add to ten", () => {
    expect(
      scoringRubricSchema.safeParse({
        parts: rubric.parts.map((part) => ({ ...part, id: "same" })),
      }).success,
    ).toBe(false);
    expect(
      scoringRubricSchema.safeParse({
        parts: rubric.parts.map((part) => ({ ...part, maximum: 1 })),
      }).success,
    ).toBe(false);
  });
});
