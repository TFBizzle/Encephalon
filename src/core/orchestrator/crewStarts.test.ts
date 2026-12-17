/**
 * Work started or filed with a special crew (the captain's special-crew
 * plan, part 3): the host finds the crew among those on for the project,
 * stamps its level, reasoning and preferred model unless the first mate named
 * its own, briefs the crewmate with one line naming the crew and its
 * playbook, and refuses a crew that does not exist naming those that do.
 * Each case drives the supervisor's real intake over real runbooks.
 */
import { describe, expect, it, vi } from "vitest";
import {
  fakeCrewmate,
  fakeCrewTimersEachTest,
  intentOf,
  setup,
  tick,
} from "../../../tests/helpers/crewHarness";
import { crewRunbooks } from "../../../tests/helpers/crewRunbook";

fakeCrewTimersEachTest();

async function crewSetup() {
  const crewmate = fakeCrewmate();
  const { books } = crewRunbooks();
  const h = setup(crewmate, { runbooks: books });
  return { ...h, crewmate };
}

describe("spawning with a crew", () => {
  it("stamps the crew's level, reasoning and preferred model, and briefs its playbook", async () => {
    const h = await crewSetup();
    const { taskId } = await h.supervisor.intake.commission({
      title: "Fix the red check",
      intent: intentOf("fix the red check on the meter branch"),
      shape: { crew: "test-and-ci-fix", kind: "fix" },
    });
    expect(h.tasks.get(taskId)?.shape).toMatchObject({
      crew: "test-and-ci-fix",
      intelligence: "medium",
      override_reasoning: "high",
      review_model: "openai-codex/gpt-5.5",
    });
    await vi.waitFor(() => expect(h.crewmate.promptCalls).toHaveLength(1));
    expect(h.crewmate.promptCalls[0]).toContain(
      "Special crew: Test and CI fix (test-and-ci-fix). Open its playbook, the skill ci-fixing, before you start the work.",
    );
  });

  it("keeps the level and reasoning the first mate named over the crew's", async () => {
    const h = await crewSetup();
    const { taskId } = await h.supervisor.intake.commission({
      title: "Fix the red check",
      intent: intentOf("fix the red check on the meter branch"),
      shape: {
        crew: "test-and-ci-fix",
        kind: "fix",
        intelligence: "high",
        override_reasoning: "low",
      },
    });
    expect(h.tasks.get(taskId)?.shape).toMatchObject({
      crew: "test-and-ci-fix",
      intelligence: "high",
      override_reasoning: "low",
    });
  });

  it("starts work with no crew with no crew line", async () => {
    const h = await crewSetup();
    const { taskId } = await h.supervisor.intake.commission({
      title: "Fix the meter",
      intent: intentOf("fix the meter's unit"),
    });
    expect(h.tasks.get(taskId)?.shape?.crew).toBeUndefined();
    await vi.waitFor(() => expect(h.crewmate.promptCalls).toHaveLength(1));
    expect(h.crewmate.promptCalls[0]).not.toContain("Special crew:");
  });

  it("refuses a crew no runbook declares, naming the crews that exist, and starts nothing", async () => {
    const h = await crewSetup();
    const before = h.tasks.list().length;
    await expect(
      h.supervisor.intake.commission({
        title: "Fix the red check",
        intent: intentOf("fix the red check"),
        shape: { crew: "ghost" },
      }),
    ).rejects.toThrow(
      'Nothing was spawned. No crew "ghost" is on for this project. Crews: test-and-ci-fix.',
    );
    expect(h.tasks.list()).toHaveLength(before);
  });
});

describe("filing with a crew", () => {
  it("stamps the crew on a queued row, and a crew of another project is not on for this one", () => {
    const { books } = crewRunbooks();
    const h = setup(fakeCrewmate(), { runbooks: books });
    const planned = h.supervisor.intake.plan({
      title: "Fix the red check",
      intent: intentOf("fix the red check"),
      shape: { crew: "test-and-ci-fix" },
    });
    expect(planned.shape).toMatchObject({ crew: "test-and-ci-fix", intelligence: "medium" });
    expect(() =>
      h.supervisor.intake.plan({
        title: "Tune the meter",
        intent: intentOf("tune the meter"),
        shape: { crew: "meter-tuning" },
      }),
    ).toThrow('Nothing was filed. No crew "meter-tuning" is on for this project.');
  });

  it("moves open work to a crew, and off it again, through the task edit", async () => {
    const { books } = crewRunbooks();
    const h = setup(fakeCrewmate(), { runbooks: books });
    const planned = h.supervisor.intake.plan({
      title: "Fix the red check",
      intent: intentOf("fix the red check"),
    });
    const crews = books.crewsFor(undefined);
    h.tasks.updateFields(planned.id, { crew: { id: "test-and-ci-fix", crews } }, "firstmate");
    expect(h.tasks.get(planned.id)?.shape).toMatchObject({
      crew: "test-and-ci-fix",
      intelligence: "medium",
    });
    h.tasks.updateFields(planned.id, { crew: { id: "", crews } }, "firstmate");
    expect(h.tasks.get(planned.id)?.shape?.crew).toBeUndefined();
    expect(h.tasks.get(planned.id)?.shape?.intelligence).toBeUndefined();
    expect(() =>
      h.tasks.updateFields(planned.id, { crew: { id: "ghost", crews } }, "firstmate"),
    ).toThrow('No crew "ghost" is on for this project. Crews: test-and-ci-fix.');
    await tick();
  });
});
