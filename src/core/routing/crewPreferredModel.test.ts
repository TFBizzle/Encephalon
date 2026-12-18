/**
 * A special crew's preferred model is a preference on the review's
 * preferred-model path, never a pin (the captain's special-crew plan, part
 * 3): routing tries it first, and when no sign-in serves it the start goes
 * on with the usual pick and the routing row says why. A model the first
 * mate names is the contrast: it is a pin, and a start that cannot be served
 * by it waits. Every combination of served models up to the bound below runs
 * on the real router.
 */
import type { WorkShape } from "@shared/routingPolicy";
import { describe, expect, it } from "vitest";
import { openInMemoryDatabase } from "../storage/db";
import { DecisionStore } from "../storage/decisionStore";
import { SettingsStore } from "../storage/settingsStore";
import { Router } from "./router";

const PREFERRED = { provider: "openai-codex", id: "gpt-5.5" };
const USUAL = { provider: "openai-codex", id: "gpt-5.6-terra" };
const OTHER = { provider: "openai-codex", id: "gpt-5.6-sol" };
const QUOTA = {
  generatedAt: "now",
  models: [PREFERRED, USUAL, OTHER].map((model) => ({
    provider: "codex",
    id: model.id,
    label: model.id,
    effectivePercentRemaining: 80,
  })),
};

/** Every subset of the three models a sign-in might serve. */
const SERVED = [
  [],
  [PREFERRED],
  [USUAL],
  [OTHER],
  [PREFERRED, USUAL],
  [USUAL, OTHER],
  [PREFERRED, OTHER],
  [PREFERRED, USUAL, OTHER],
];
const LEVELS = ["low", "medium", "high"] as const;

function route(served: readonly { provider: string; id: string }[], shape: WorkShape) {
  const db = openInMemoryDatabase();
  const router = new Router({
    decisions: new DecisionStore(db),
    settings: new SettingsStore(db),
    quota: { latestModels: () => QUOTA, latest: () => undefined } as never,
    availableModels: () => [...served],
  });
  const result = router.decide("crew-task", "fix the red check", shape, {
    placed: { work: [], samples: [], charges: {} },
  });
  const row = db
    .prepare("SELECT reasons_json FROM routing_decisions WHERE task_id = ?")
    .get("crew-task") as {
    reasons_json: string;
  };
  return { result, reasons: JSON.parse(row.reasons_json) as string[] };
}

const crewShape = (level: (typeof LEVELS)[number]): WorkShape => ({
  kind: "fix",
  crew: "test-and-ci-fix",
  intelligence: level,
  review_model: `${PREFERRED.provider}/${PREFERRED.id}`,
});

describe("a crew start's routing, over every set of served models and each level", () => {
  it("never waits on the preferred model: a model is chosen whenever any is served", () => {
    for (const served of SERVED)
      for (const level of LEVELS) {
        const { result } = route(served, crewShape(level));
        const where = `${served.map((model) => model.id).join(",") || "nothing served"} at ${level}`;
        if (served.length === 0) {
          expect(result.choice, where).toBeUndefined();
          continue;
        }
        expect(result.choice, where).toBeDefined();
        expect(result.named, where).toBeUndefined();
        expect(
          served.map((model) => `${model.provider}/${model.id}`),
          where,
        ).toContain(`${result.choice?.provider}/${result.choice?.id}`);
      }
  });

  it("takes the preferred model when it is served, and says so on the routing row", () => {
    for (const served of SERVED.filter((models) => models.includes(PREFERRED)))
      for (const level of LEVELS) {
        const { result, reasons } = route(served, crewShape(level));
        expect(result.choice, `${served.length} served at ${level}`).toEqual(PREFERRED);
        expect(reasons).toContain("preferred openai-codex/gpt-5.5");
        expect(reasons).toContain("crew test-and-ci-fix");
      }
  });

  it("goes on with the usual pick when no sign-in serves it, and records that it was passed over", () => {
    for (const served of SERVED.filter(
      (models) => models.length > 0 && !models.includes(PREFERRED),
    ))
      for (const level of LEVELS) {
        const { result, reasons } = route(served, crewShape(level));
        expect(result.choice, `${served.length} served at ${level}`).toBeDefined();
        expect(result.preferPassed).toBe("no sign-in serves it here");
        expect(reasons).toContain(
          "passed over the preferred openai-codex/gpt-5.5: no sign-in serves it here",
        );
      }
  });

  it("is a pin that waits when the first mate names the same unserved model instead", () => {
    const { result } = route([USUAL, OTHER], {
      kind: "fix",
      override_model_id: `${PREFERRED.provider}/${PREFERRED.id}`,
    });
    expect(result.named).toBe(false);
  });
});
