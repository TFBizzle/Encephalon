/**
 * Work started or filed with a special crew (the captain's special-crew
 * plan, part 3): the host finds the crew among those on for the project,
 * stamps its level, reasoning and preferred model unless the first mate named
 * its own, briefs the crewmate with one line naming the crew and its
 * playbook, and refuses a crew that does not exist naming those that do.
 * Each case drives the supervisor's real intake over real runbooks.
 */
import { NO_POLICY } from "@shared/managedPolicy";
import { describe, expect, it, vi } from "vitest";
import {
  fakeCrewmate,
  fakeCrewTimersEachTest,
  intentOf,
  setup,
  tick,
} from "../../../tests/helpers/crewHarness";
import { crewRunbooks } from "../../../tests/helpers/crewRunbook";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import { queryTasks } from "../tasks/taskQuery";
import { seedProject } from "../workspace/seedProject";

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

describe("a stronger-model retry of crew work", () => {
  it("keeps the crew and its brief line, and prefers no model below the stronger level", async () => {
    const retry = fakeCrewmate();
    const { books } = crewRunbooks();
    const first = fakeCrewmate();
    const h = setup(first, { runbooks: books, crewmates: [retry] });
    const { taskId } = await h.supervisor.intake.commission({
      title: "Fix the red check",
      intent: intentOf("fix the red check on the meter branch"),
      shape: { crew: "test-and-ci-fix", kind: "fix" },
    });
    await vi.waitFor(() => expect(first.promptCalls).toHaveLength(1));
    first.finishPrompt();
    await tick();
    const key = h.tasks.get(taskId)?.key ?? taskId;
    const again = await h.supervisor.intake.commission({
      title: "Fix the red check again",
      intent: intentOf("fix the red check on the meter branch"),
      shape: { escalate_from: key, intelligence: "high" },
    });
    expect(h.tasks.get(again.taskId)?.shape).toMatchObject({
      crew: "test-and-ci-fix",
      intelligence: "high",
    });
    expect(h.tasks.get(again.taskId)?.shape?.review_model).toBeUndefined();
    await vi.waitFor(() => expect(retry.promptCalls.length).toBeGreaterThan(0));
    expect(retry.promptCalls[0]).toContain("Special crew: Test and CI fix");
  });
});

describe("the brief line under a task's serving", () => {
  async function briefUnder(disablePersonalResources: boolean): Promise<string> {
    const crewmate = fakeCrewmate();
    const { books } = crewRunbooks();
    const h = setup(crewmate, {
      runbooks: books,
      policyOf: () => ({ ...NO_POLICY, disablePersonalResources }),
    });
    await h.supervisor.intake.commission({
      title: "Fix the red check",
      intent: intentOf("fix the red check on the meter branch"),
      shape: { crew: "test-and-ci-fix", kind: "fix" },
    });
    await vi.waitFor(() => expect(crewmate.promptCalls).toHaveLength(1));
    return crewmate.promptCalls[0] ?? "";
  }

  it("names the playbook where the crew's runbook is served and not where a policy withholds it", async () => {
    expect(await briefUnder(false)).toContain("Special crew: Test and CI fix");
    expect(await briefUnder(true)).not.toContain("Special crew:");
  });
});

describe("moving work and naming its crew in one update", () => {
  it("looks the crew up in the repository the work lands in, not the one it left", () => {
    const { books } = crewRunbooks();
    const h = setup(fakeCrewmate(), { runbooks: books });
    seedProject(h.db, {
      id: "other",
      name: "other",
      path: scratchDir("inf-crew-other-"),
      key: "OTH",
    });
    seedProject(h.db, {
      id: "meter",
      name: "meter",
      path: scratchDir("inf-crew-meter-"),
      project: "proj-other",
    });
    const planned = h.supervisor.intake.plan({
      title: "Tune the meter",
      intent: intentOf("tune the meter's unit"),
      repoId: "other",
    });
    const crew = {
      id: "meter-tuning",
      crewsFor: (repoId?: string) => books.crewsFor(repoId),
    };
    expect(() => h.tasks.updateFields(planned.id, { crew }, "firstmate")).toThrow(
      'No crew "meter-tuning" is on for this project.',
    );
    h.tasks.updateFields(planned.id, { repository: "meter", crew }, "firstmate");
    expect(h.tasks.get(planned.id)).toMatchObject({
      repoId: "meter",
      shape: { crew: "meter-tuning", intelligence: "high" },
    });
  });
});

describe("where a crew shows", () => {
  it("is read by key, the runbooks list the crews on for a project, and a task with none shows none", () => {
    const { books } = crewRunbooks();
    const h = setup(fakeCrewmate(), { runbooks: books });
    const crewed = h.supervisor.intake.plan({
      title: "Fix the red check",
      intent: intentOf("fix the red check"),
      shape: { crew: "test-and-ci-fix" },
    });
    const plain = h.supervisor.intake.plan({ title: "Tune", intent: intentOf("tune it") });
    const read = (id: string) =>
      queryTasks(h.tasks, { key: h.tasks.get(id)?.key ?? id }, () => undefined).rows[0];
    expect(read(crewed.id)?.crew).toBe("test-and-ci-fix");
    expect(read(plain.id)?.crew).toBeUndefined();
    expect(books.crewsFor(undefined).map((crew) => crew.id)).toEqual(["test-and-ci-fix"]);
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
    const crew = (id: string) => ({ id, crewsFor: (repoId?: string) => books.crewsFor(repoId) });
    h.tasks.updateFields(planned.id, { crew: crew("test-and-ci-fix") }, "firstmate");
    expect(h.tasks.get(planned.id)?.shape).toMatchObject({
      crew: "test-and-ci-fix",
      intelligence: "medium",
    });
    h.tasks.updateFields(planned.id, { crew: crew("") }, "firstmate");
    expect(h.tasks.get(planned.id)?.shape?.crew).toBeUndefined();
    expect(h.tasks.get(planned.id)?.shape?.intelligence).toBeUndefined();
    expect(() => h.tasks.updateFields(planned.id, { crew: crew("ghost") }, "firstmate")).toThrow(
      'No crew "ghost" is on for this project. Crews: test-and-ci-fix.',
    );
    await tick();
  });
});
