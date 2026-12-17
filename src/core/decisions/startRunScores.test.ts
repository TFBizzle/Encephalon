import { scoringRubricSchema } from "@shared/encephalonScoring";
import { describe, expect, it } from "vitest";
import { openInMemoryDatabase } from "../storage/db";
import { DecisionStore } from "../storage/decisionStore";
import { TaskSessionStore } from "../storage/taskSessionStore";
import { seedTask } from "../tasks/seedTask";
import { TaskService } from "../tasks/taskService";
import { runScoreFacts, startRunScores } from "./startRunScores";

const part = (id: string, maximum: number) => ({
  id,
  name: id,
  maximum,
  full: "Everything",
  half: "Some",
  zero: "None",
});
const rubric = scoringRubricSchema.parse({
  parts: [
    part("outcome", 3),
    part("effort", 2),
    part("quality", 2),
    part("speed", 2),
    part("lessons", 1),
  ],
});
const session = {
  conversation: "c1",
  resume_token: "t",
  file: "f",
  computer: null,
  device_id: null,
  provider: "openai-codex",
  model: "gpt",
  account_id: null,
  opened_at: 1,
  last_at: 2,
  began: "start",
};

function setup(kind: "fix" | "review") {
  const db = openInMemoryDatabase();
  const tasks = new TaskService({ db, strict: true });
  seedTask(tasks, {
    id: "built",
    title: "Fix launch",
    status: "idle",
    shape: { kind, kind_source: "classifier:xai/grok" },
  });
  new TaskSessionStore(db).record("built", session);
  const ledger = new DecisionStore(db);
  ledger.recordRouting({
    taskId: "built",
    provider: "openai-codex",
    model: "gpt",
    bucket: "standard",
    rule: "R1",
    served: "standard",
    reasons: [],
  });
  const asked: string[] = [];
  const models = {
    allowsUse: () => true,
    decideUsing: async (
      _m: unknown,
      caller: { purpose: string; taskId?: string },
      state: { facts: object },
      questions: object,
    ) => {
      asked.push(JSON.stringify({ caller, state }));
      return Object.fromEntries(
        Object.keys(questions).map((id) => [
          id,
          { outcome: "answered", value: id === "outcome" ? "3" : "1", source: "xai/grok" },
        ]),
      );
    },
  };
  const scores = startRunScores({
    db,
    tasks,
    models: models as never,
    runbooks: { scoring: () => ({ rubric, hash: "b".repeat(64) }) },
    questionModels: () =>
      ({
        availableModels: () => [
          { provider: "openai-codex", id: "gpt" },
          { provider: "xai", id: "grok" },
        ],
      }) as never,
  });
  return { db, tasks, ledger, scores, asked };
}

describe("scoring a task as it closes", () => {
  it("saves one score from a model of another maker, booked under its own purpose", async () => {
    const { db, tasks, ledger, scores, asked } = setup("fix");
    try {
      tasks.close("built", { status: "done", reason: "finished", actor: "host" });
      await scores.score("built");
      expect(ledger.score("built")).toMatchObject({
        total: 7,
        scorer: { provider: "xai", model: "grok" },
        builder: { provider: "openai-codex", model: "gpt" },
      });
      expect(asked).toHaveLength(1);
      expect(JSON.parse(asked[0] as string).caller).toEqual({
        purpose: "run-score",
        use: "run-score",
        together: true,
      });
    } finally {
      scores.stop();
      db.close();
    }
  });

  it("scores nothing for a review task", async () => {
    const { db, tasks, ledger, scores, asked } = setup("review");
    try {
      tasks.close("built", { status: "done", reason: "finished", actor: "host" });
      await scores.score("built");
      expect(ledger.score("built")).toBeUndefined();
      expect(asked).toHaveLength(0);
    } finally {
      scores.stop();
      db.close();
    }
  });

  it("hands over record facts with no spending", () => {
    const { db, tasks, scores } = setup("fix");
    try {
      tasks.close("built", { status: "done", reason: "finished", actor: "host" });
      const facts = runScoreFacts(db, tasks, tasks.get("built") as never);
      expect(Object.keys(facts).join(" ")).not.toMatch(/cost|token/iu);
      expect(facts).toMatchObject({ closeReason: "finished", freshTries: 0, reviewRounds: 0 });
    } finally {
      scores.stop();
      db.close();
    }
  });
});
