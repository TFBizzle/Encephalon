import { describe, expect, it } from "vitest";
import { loadYamlFile } from "./helpers/releaseWorkflows";

// The task "Regenerate an upstream sync's generated files on GitHub" (ENCE-358's
// answer): the sync's regeneration runs on GitHub's machines, from the default
// branch's workflow, and its write job runs none of the release's code.

type Step = { run?: string; uses?: string; with?: Record<string, unknown> };
type Job = {
  if?: string;
  needs?: string;
  permissions?: Record<string, string>;
  steps: Step[];
  "runs-on": string;
};
type Workflow = {
  on: { pull_request_target?: { types: string[] }; [event: string]: unknown };
  permissions: Record<string, string>;
  jobs: Record<string, Job>;
};

describe("the sync regenerate workflow", () => {
  const workflow = loadYamlFile(".github/workflows/sync-regenerate.yml") as Workflow;
  const { regenerate, push } = workflow.jobs;

  it("runs from the default branch, never the pull request's own copy", () => {
    expect(Object.keys(workflow.on)).toEqual(["pull_request_target"]);
    expect(workflow.on.pull_request_target?.types).toEqual(["opened", "reopened", "synchronize"]);
  });

  it("runs only for a sync's pull request from a branch of this repository", () => {
    expect(regenerate?.if).toContain("head.repo.full_name == github.repository");
    expect(regenerate?.if).toContain("chore(sync): merge upstream v");
  });

  it("runs the release's generators with a read-only token and keeps no credential", () => {
    expect(workflow.permissions).toEqual({ contents: "read" });
    expect(regenerate?.permissions).toBeUndefined();
    const checkout = regenerate?.steps[0];
    expect(checkout?.with?.["persist-credentials"]).toBe(false);
    expect(regenerate?.steps.map((step) => step.run)).toContain(
      'node scripts/batch-regenerate.ts --out "$RUNNER_TEMP/regenerated"',
    );
  });

  it("pushes with the one write token in a job that runs no project script", () => {
    expect(push?.permissions).toEqual({ contents: "write" });
    expect(push?.needs).toBe("regenerate");
    const runs = push?.steps.map((step) => step.run ?? "").join("\n") ?? "";
    expect(runs).not.toMatch(/\bpnpm\b|\bnode\b|scripts\//);
    expect(runs).toContain('--source "origin/$MAIN" linguist-generated');
  });
});
