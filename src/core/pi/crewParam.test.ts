/**
 * The `crew` parameter of the three tools that start or file work (the
 * captain's special-crew plan, part 3): each hands the crew id to the host
 * as the first mate wrote it, trimmed, and an omitted crew adds nothing.
 */
import { describe, expect, it, vi } from "vitest";
import { type CrewDelegate, createCrewTools } from "./crewTools";
import { createTaskTools, type TaskToolsDelegate } from "./taskTools";
import { piToolsOf } from "./toolSpec";

type Run = (id: string, params: Record<string, unknown>) => Promise<unknown>;

function crewTool(name: string, delegate: Partial<CrewDelegate>) {
  const tools = piToolsOf(createCrewTools(delegate as CrewDelegate)) as unknown as {
    name: string;
    execute: Run;
  }[];
  return tools.find((tool) => tool.name === name)?.execute as Run;
}

function taskTool(name: string, delegate: Partial<TaskToolsDelegate>) {
  const tools = piToolsOf(createTaskTools(delegate as TaskToolsDelegate)) as unknown as {
    name: string;
    execute: Run;
  }[];
  return tools.find((tool) => tool.name === name)?.execute as Run;
}

const spawnArgs = { title: "Fix check", goal: "The check passes", user_words: "fix it" };

describe("the crew parameter", () => {
  it("spawn_crewmate hands the crew to the host in the shape ask", async () => {
    const commission = vi.fn(async () => ({ taskId: "ab12cd34", crewmate: "starting" }));
    await crewTool("spawn_crewmate", { commission })("t1", {
      ...spawnArgs,
      crew: " test-and-ci-fix ",
    });
    expect(commission).toHaveBeenCalledWith(
      expect.objectContaining({ shape: { crew: "test-and-ci-fix" } }),
    );
  });

  it("spawn_crewmate with no crew adds none", async () => {
    const commission = vi.fn(async (_input: object) => ({
      taskId: "ab12cd34",
      crewmate: "starting",
    }));
    await crewTool("spawn_crewmate", { commission })("t1", spawnArgs);
    expect(commission.mock.calls[0]?.[0]).not.toHaveProperty("shape");
  });

  it("create_task files the crew in the shape", async () => {
    const plan = vi.fn(() => ({ taskId: "ab12cd34", key: "T-1", text: "Planned T-1" }));
    await taskTool("create_task", { plan })("t1", {
      title: "Fix check",
      goal: "The check passes",
      crew: "test-and-ci-fix",
    });
    expect(plan).toHaveBeenCalledWith(
      expect.objectContaining({ shape: { crew: "test-and-ci-fix" } }),
    );
  });

  it("update_task moves work to a crew, and an empty crew takes it off", async () => {
    const update = vi.fn((_input: { crew?: string }) => ({ text: "Updated", ok: true }));
    const run = taskTool("update_task", { update });
    await run("t1", { task: "T-1", crew: "test-and-ci-fix" });
    await run("t2", { task: "T-1", crew: "" });
    expect(update.mock.calls.map(([input]) => input.crew)).toEqual(["test-and-ci-fix", ""]);
  });
});
