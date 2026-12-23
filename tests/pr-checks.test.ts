import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { insideTests, reachedTestsNeeds, sharedSteps } from "../scripts/check-changed.ts";
import { unitRepeatsNeeds } from "../scripts/heavy-run-place.ts";
import { CODE_CHECKS_STEPS, HOSTED_ONLY, runCommand, SHARED_CHECKS } from "../scripts/pr-checks.ts";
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

/** Whether a pull request or a pushed task branch starts the workflow: a branch push runs the same checks. */
const startsOnChange = (file: string): boolean => {
  const on = (loadYamlFile(`.github/workflows/${file}`) as Workflow).on;
  if (typeof on === "string") return on === "pull_request" || on === "pull_request_target";
  const triggers = (on ?? {}) as Record<string, { branches?: string[] } | null>;
  return (
    "pull_request" in triggers ||
    "pull_request_target" in triggers ||
    Boolean(triggers.push?.branches?.some((branch) => branch.startsWith("inf/")))
  );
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
    const unnamed = workflowFiles.filter((file) => startsOnChange(file) && !named.has(file));
    expect(unnamed).toEqual([]);
    for (const item of HOSTED_ONLY)
      expect(existsSync(join(root, ".github/workflows", item.workflow)), item.workflow).toBe(true);
  });

  it("decides on every other step of ci.yml's code-checks job, and lists no step the job lacks", () => {
    const runs = (
      (loadYamlFile(".github/workflows/ci.yml") as Workflow).jobs?.["code-checks"]?.steps ?? []
    )
      .map((step) => step.run ?? "")
      .filter((run) => run && !run.includes("scripts/pr-checks.ts run "));
    expect(runs.filter((run) => !CODE_CHECKS_STEPS.some((step) => step.run === run))).toEqual([]);
    expect(
      CODE_CHECKS_STEPS.filter((step) => !runs.includes(step.run)).map((step) => step.why),
    ).toEqual([]);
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
    expect(
      runCommand("reached-tests", { main: "origin/main", base: "abc", maxWorkers: 1 }),
    ).toEqual([
      "node",
      "scripts/unit-repeats.ts",
      "--reach",
      "--base",
      "abc",
      "--max-workers",
      "1",
      "--run",
    ]);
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
  // The formula's own figures are owned by tests/heavy-run-place.test.ts; one worker holds no more than it sizes.
  it("asks for nothing when no test is selected and for the formula's place in one worker otherwise", () => {
    expect(reachedTestsNeeds(0)).toBeUndefined();
    expect(reachedTestsNeeds(1)).toEqual(unitRepeatsNeeds(1, 1).needs);
    expect(reachedTestsNeeds(150)).toEqual(unitRepeatsNeeds(150, 1).needs);
    expect(reachedTestsNeeds(150)?.processors).toBe(1);
  });
});

describe("a check started inside the tests it would start", () => {
  it("is told so by Vitest's own variable and not by a person's shell", () => {
    expect(insideTests({ VITEST: "true" })).toBe(true);
    expect(insideTests({})).toBe(false);
  });
});
