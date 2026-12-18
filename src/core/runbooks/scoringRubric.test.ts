import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { checkRunbookFiles } from "./runbookFiles";
import { readScoringRubric } from "./scoringRubric";

const rubric = {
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
      name: "Effort",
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
};

describe("the approved runbook scoring declaration", () => {
  it("checks a rubric on admission and reads its content fingerprint", () => {
    const root = mkdtempSync(join(tmpdir(), "score-rubric-"));
    try {
      writeFileSync(
        join(root, "runbook.json"),
        JSON.stringify({
          id: "special-crew",
          name: "Special crew",
          description: "Scores",
          author: "Example",
          version: "1",
          scoring: "rubric.json",
        }),
      );
      writeFileSync(join(root, "rubric.json"), JSON.stringify(rubric));
      const manifest = checkRunbookFiles(root);
      expect(readScoringRubric(root, manifest)).toMatchObject({
        rubric,
        hash: expect.stringMatching(/^[a-f0-9]{64}$/),
      });
      writeFileSync(join(root, "rubric.json"), JSON.stringify({ parts: rubric.parts.slice(0, 4) }));
      expect(() => checkRunbookFiles(root)).toThrow();
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("refuses a scoring path outside the runbook", () => {
    const root = mkdtempSync(join(tmpdir(), "score-rubric-"));
    try {
      expect(() => readScoringRubric(root, { scoring: "../rubric.json" })).toThrow();
      expect(readScoringRubric(root, {})).toBeUndefined();
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
