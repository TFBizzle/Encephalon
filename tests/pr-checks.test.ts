import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { reachedTestsNeeds, sharedSteps } from "../scripts/check-changed.ts";
import { HOSTED_ONLY, runCommand, SHARED_CHECKS } from "../scripts/pr-checks.ts";
import { loadYamlFile, root } from "./helpers/releaseWorkflows";

// Intent: PERS-57's fix 1 (the captain's "Start now"): one shared definition lists the checks a pull request must
// pass, CI and the local check before a push both run it, and a part that only runs on hosted machines is named.

type Workflow = { on?: unknown; jobs?: Record<string, { steps?: { run?: string }[] }> };

const workflowFiles = readdirSync(join(root, ".github/workflows")).filter((file) =>
  file.endsWith(".yml"),
);

/** Every `run` command of a workflow, whichever job holds it. */
const runsOf = (file: string): string[] =>
  Object.values((loadYamlFile(`.github/workflows/${file}`) as Workflow).jobs ?? {}).flatMap((job) =>
    (job.steps ?? []).map((step) => step.run ?? ""),
  );

const startsOnPullRequest = (file: string): boolean => {
  const on = (loadYamlFile(`.github/workflows/${file}`) as Workflow).on;
  return typeof on === "string"
    ? on === "pull_request"
    : Object.keys((on ?? {}) as object).includes("pull_request");
};

describe("the shared pull request checks", () => {
  it.each(SHARED_CHECKS.map((check) => [check.id, check.workflow]))(
    "%s runs in %s through the shared runner, as the local check starts it",
    (id, workflow) => {
      const runs = runsOf(workflow as string).filter(
        (run) =>
          run.startsWith(`node scripts/pr-checks.ts run ${id} `) ||
          run === `node scripts/pr-checks.ts run ${id}`,
      );
      expect(runs.length).toBeGreaterThan(0);
    },
  );

  it("names every workflow a pull request starts, as a shared check or one that runs only on hosted machines", () => {
    const named = new Set([
      ...SHARED_CHECKS.map((check) => check.workflow),
      ...HOSTED_ONLY.map((item) => item.workflow),
    ]);
    const unnamed = workflowFiles.filter((file) => startsOnPullRequest(file) && !named.has(file));
    expect(unnamed).toEqual([]);
    for (const item of HOSTED_ONLY)
      expect(existsSync(join(root, ".github/workflows", item.workflow)), item.workflow).toBe(true);
  });

  it("keeps no workflow step that runs a shared check's script directly", () => {
    const direct = [
      "scripts/release-notes-change.sh",
      "scripts/languages-on-main.sh",
      "scripts/file-sizes.ts --headroom",
      "scripts/phone-contract-flag.ts",
      "scripts/encephalon/surface-names.ts",
    ];
    // batch-checks.yml reads the swept batch, a different check from a branch's, so it keeps its own commands.
    const stray = SHARED_CHECKS.map((check) => check.workflow)
      .filter((file, at, all) => all.indexOf(file) === at)
      .flatMap((file) =>
        runsOf(file)
          .filter((run) =>
            direct.some((script) => run.includes(script) && !run.includes("pr-checks.ts")),
          )
          .map((run) => `${file}: ${run}`),
      );
    expect(stray).toEqual([]);
  });

  it("starts the tests a change reaches as CI's part step does, and in one piece locally", () => {
    expect(runCommand("reached-tests", { main: "origin/main", base: "abc", part: "2" })).toEqual([
      "node",
      "scripts/unit-repeats.ts",
      "--reach",
      "--base",
      "abc",
      "--part",
      "2",
      "--run",
    ]);
    expect(runCommand("reached-tests", { main: "origin/main", base: "abc", head: "snap" })).toEqual(
      ["node", "scripts/unit-repeats.ts", "--reach", "--base", "abc", "--head", "snap", "--run"],
    );
    expect(runCommand("reached-tests", { main: "origin/main", base: "abc" })).toEqual([
      "node",
      "scripts/unit-repeats.ts",
      "--reach",
      "--base",
      "abc",
      "--run",
    ]);
  });

  it("starts each quick check locally with the refs it reads, the history checks in the snapshot", () => {
    const steps = sharedSteps(SHARED_CHECKS, { main: "origin/main", base: "abc" }, "/snap");
    expect(steps.map((step) => [step.args.slice(0, 3).join(" "), step.cwd])).toEqual([
      ["scripts/pr-checks.ts run release-notes", "/snap"],
      ["scripts/pr-checks.ts run languages-on-main", "/snap"],
      ["scripts/pr-checks.ts run size-headroom", undefined],
      ["scripts/pr-checks.ts run phone-contract", undefined],
      ["scripts/pr-checks.ts run surface-names", undefined],
    ]);
    expect(steps[0]?.args).toEqual([
      "scripts/pr-checks.ts",
      "run",
      "release-notes",
      "--main",
      "origin/main",
    ]);
    expect(steps[2]?.args).toEqual([
      "scripts/pr-checks.ts",
      "run",
      "size-headroom",
      "--base",
      "abc",
    ]);
  });
});

describe("the place the tests a change reaches ask for", () => {
  // Measured on the PS5: 150 files in two workers peaked at 9245 MiB and the computer stopped the run, so one worker asks for at most 7168 MiB.
  it("asks for nothing when no test is selected, a small place for one file and the measured ceiling for many", () => {
    expect(reachedTestsNeeds(0)).toBeUndefined();
    expect(reachedTestsNeeds(1)).toEqual({ processors: 1, memoryMib: 5120 });
    expect(reachedTestsNeeds(150)).toEqual({ processors: 1, memoryMib: 7168 });
  });
});
