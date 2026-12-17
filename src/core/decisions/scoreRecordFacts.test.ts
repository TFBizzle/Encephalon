import { describe, expect, it } from "vitest";
import { finalLessons, medianOf } from "./scoreRecordFacts";

describe("the approved scoring record facts", () => {
  it("takes only the final report's Lessons line", () => {
    expect(
      finalLessons([
        { text: "Intent: Fix startup\nLessons: Keep the old fixture." },
        { text: "Verified: The journey passed\nLessons: Use the isolated launcher." },
      ]),
    ).toBe("Use the isolated launcher.");
    expect(
      finalLessons([
        { text: "Lessons: Old finding" },
        { text: "Verified: The new version passed." },
      ]),
    ).toBeNull();
  });

  it("takes the middle of the peers' working times", () => {
    expect(medianOf([300, 100, 500])).toBe(300);
    expect(medianOf([100, 300])).toBe(200);
    expect(medianOf([])).toBeNull();
  });
});
