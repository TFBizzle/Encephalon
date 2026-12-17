import { scoringRubricSchema } from "@shared/encephalonScoring";
import { describe, expect, it } from "vitest";
import { seedDelivery } from "../../../tests/helpers/taskDelivery";
import { openInMemoryDatabase } from "../storage/db";
import { DecisionStore } from "../storage/decisionStore";
import { TaskEventStore } from "../storage/taskEventStore";
import { TaskSessionStore } from "../storage/taskSessionStore";
import { TaskTimeStore } from "../storage/taskTimeStore";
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

function setup(
  kind: "fix" | "review",
  routableOther = true,
  signedIn: string[] = [],
  scoringOn = true,
) {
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
    allowsUse: (use: string) => use !== "run-score" || scoringOn,
    decideUsing: async (
      model: { options: { availableModels: () => { provider: string; id: string }[] } },
      caller: { purpose: string; taskId?: string },
      state: { facts: object },
      questions: object,
    ) => {
      const pool = model.options.availableModels();
      asked.push(JSON.stringify({ caller, state, pool: pool.map((entry) => entry.provider) }));
      const first = pool[0];
      return Object.fromEntries(
        Object.keys(questions).map((id) => [
          id,
          {
            outcome: "answered",
            value: id === "outcome" ? "3" : "1",
            source: `${first?.provider}/${first?.id}`,
          },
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
          ...(routableOther ? [{ provider: "xai", id: "grok" }] : []),
        ],
        namedModels: () => [
          { provider: "openai-codex", id: "gpt" },
          ...(routableOther ? [{ provider: "xai", id: "grok" }] : []),
          ...signedIn.map((provider) => ({ provider, id: "m" })),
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
      expect(JSON.parse(asked[0] as string).pool).toEqual(["xai"]);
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

  it("scores nothing when another maker is signed in but not routable", async () => {
    const { db, tasks, ledger, scores, asked } = setup("fix", false, ["anthropic-claude"]);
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

  it("uses the builder's own maker, saying why, only when no other is signed in", async () => {
    const { db, tasks, ledger, scores } = setup("fix", false);
    try {
      tasks.close("built", { status: "done", reason: "finished", actor: "host" });
      await scores.score("built");
      expect(ledger.score("built")?.fallbackReason).toBe("no-other-maker-signed-in");
    } finally {
      scores.stop();
      db.close();
    }
  });

  it("scores nothing when the Score crew tasks use is switched off", async () => {
    const { db, tasks, ledger, scores, asked } = setup("fix", true, [], false);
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

  it("hands over each fact from the record that owns it", () => {
    const { db, tasks, scores } = setup("fix");
    try {
      const shape = { kind: "fix", kind_source: "classifier:xai/grok" } as const;
      // Finished peers: two of the same kind kept 100 and 300 ms of work, one of another kind 900 ms.
      for (const [id, kind, ms] of [
        ["peer-a", "fix", 100],
        ["peer-b", "fix", 300],
        ["peer-c", "chore", 900],
      ] as const) {
        seedTask(tasks, {
          id,
          title: id,
          status: "failed",
          shape: { ...shape, kind },
        });
        new TaskTimeStore(db).keep(id, {
          from: 0,
          to: ms,
          open: false,
          lanes: [{ lane: "working", spans: [{ from: 0, to: ms }], totalMs: ms }],
        });
      }
      new TaskTimeStore(db).keep("built", {
        from: 0,
        to: 250,
        open: false,
        lanes: [{ lane: "working", spans: [{ from: 0, to: 250 }], totalMs: 250 }],
      });
      const ledger = new DecisionStore(db);
      const answer = (value: string) => ({ value, outcome: "answered" as const, version: "v" });
      for (const [key, value] of [
        ["a", "review"],
        ["b", "ordinary"],
      ] as const)
        ledger.recordCorrection({
          sourceKey: key,
          taskId: "built",
          at: 1,
          questionId: "q",
          stateSha: "s",
          answer: answer(value),
        });
      const events = new TaskEventStore(db);
      for (const [text, data] of [
        ["Review opened", { reviewOpened: true }],
        ["Review verdict", { reviewVerdict: "pass" }],
      ] as const)
        events.insert({ taskId: "built", at: 2, actor: "host", kind: "review", text, data });
      seedDelivery(tasks, "built", {
        ciRepair: { failures: [], diagnoses: [], repairs: [{ id: "r" } as never] },
      });
      tasks.close("built", { status: "done", reason: "finished", actor: "host" });
      expect(runScoreFacts(db, tasks, tasks.get("built") as never)).toMatchObject({
        corrections: 1,
        reviewRounds: 1,
        reviewVerdicts: "pass",
        checkRepairRounds: 1,
        workingMs: 250,
        medianWorkingMs: 200,
      });
    } finally {
      scores.stop();
      db.close();
    }
  });
});
