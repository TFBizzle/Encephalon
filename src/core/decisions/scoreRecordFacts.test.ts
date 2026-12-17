import type { TaskTime } from "@shared/taskTime";
import { describe, expect, it } from "vitest";
import { openInMemoryDatabase } from "../storage/db";
import { seedTask } from "../tasks/seedTask";
import { TaskService } from "../tasks/taskService";
import { finalLessons, medianWorkingTime } from "./scoreRecordFacts";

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

  it("compares working time with finished tasks of the same kind and project", () => {
    const db = openInMemoryDatabase();
    try {
      const tasks = new TaskService({ db, strict: true });
      const shape = { kind: "fix", kind_source: "classifier:xai/grok" } as const;
      const task = seedTask(tasks, { id: "current", title: "Fix launch", status: "failed", shape });
      const one = seedTask(tasks, { id: "one", title: "Fix settings", status: "failed", shape });
      const two = seedTask(tasks, { id: "two", title: "Fix tasks", status: "failed", shape });
      const other = seedTask(tasks, {
        id: "other",
        title: "Document settings",
        status: "failed",
        shape: { kind: "chore", kind_source: "classifier:xai/grok" },
      });
      const durations: Record<string, number> = { current: 50, one: 100, two: 300, other: 500 };
      const readTime = (record: typeof task): TaskTime => ({
        from: 0,
        to: 500,
        open: false,
        lanes: [
          {
            lane: "working",
            spans: [{ from: 0, to: durations[record.id] ?? 0 }],
            totalMs: durations[record.id] ?? 0,
          },
        ],
      });
      expect(medianWorkingTime(task, [task, one, two, other], readTime)).toBe(200);
      expect(medianWorkingTime(task, [task, other], readTime)).toBeNull();
    } finally {
      db.close();
    }
  });
});
