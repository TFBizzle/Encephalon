import { scoringRubricSchema } from "@shared/encephalonScoring";
import { describe, expect, it } from "vitest";
import { seedTask } from "../tasks/seedTask";
import { queryTasks } from "../tasks/taskQuery";
import { TaskService } from "../tasks/taskService";
import { openInMemoryDatabase } from "./db";
import { DecisionStore } from "./decisionStore";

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
});
const score = {
  parts: { outcome: 3, effort: 2, quality: 1, speed: 1, lessons: 1 },
  partNames: {
    outcome: "Outcome",
    effort: "Effort",
    quality: "Quality",
    speed: "Speed",
    lessons: "Lessons",
  },
  total: 8,
  rubricHash: "a".repeat(64),
  scorer: { provider: "anthropic", model: "claude" },
  builder: { provider: "openai-codex", model: "gpt" },
};

describe("the approved task score ledger", () => {
  it("keeps one validated score and publishes it through the task view", () => {
    const db = openInMemoryDatabase();
    try {
      const tasks = new TaskService({ db, strict: true });
      seedTask(tasks, { id: "score-task", title: "Repair build diagnostics", status: "idle" });
      const ledger = new DecisionStore(db);
      expect(ledger.recordScore("score-task", score, rubric)).toBe(true);
      expect(ledger.recordScore("score-task", score, rubric)).toBe(false);
      expect(ledger.score("score-task")).toEqual(score);
      expect(queryTasks(tasks, { key: "score-task" }).rows[0]?.score).toEqual({
        total: 8,
        parts: score.parts,
      });
      expect(
        db.prepare("SELECT score, score_parts FROM v_tasks_v1 WHERE task_id = ?").get("score-task"),
      ).toEqual({ score: 8, score_parts: JSON.stringify(score.parts) });
    } finally {
      db.close();
    }
  });

  it("refuses an out-of-range part even when the reported total adds up", () => {
    const db = openInMemoryDatabase();
    try {
      const ledger = new DecisionStore(db);
      const invalid = { ...score, parts: { ...score.parts, outcome: 4, quality: 0 } };
      expect(() => ledger.recordScore("score-task", invalid, rubric)).toThrow(
        "Score does not match the rubric",
      );
      expect(ledger.score("score-task")).toBeUndefined();
    } finally {
      db.close();
    }
  });
});
