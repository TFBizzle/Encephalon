import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import type { CrewCore } from "./crewCore";
import { retireLeftoverBranches } from "./leftoverBranches";

// ENCE-61 row 2: two apps that keep one repository folder mark task branches
// the same way, so a branch this app has no record of is the other app's.
it("retires a closed task's branch and leaves one whose task this app has no record of", async () => {
  const workspaceDir = scratchDir("leftover-branches-");
  mkdirSync(join(workspaceDir, ".git"));
  const retired: string[] = [];
  const records: Record<string, { status: string; workspaceState: string }> = {
    closed1: { status: "done", workspaceState: "removed" },
    live1: { status: "active", workspaceState: "present" },
  };
  const core = {
    options: {
      paths: { defaultWorkspaceDir: workspaceDir },
      repos: { list: () => [] },
      tasks: { get: (id: string) => records[id] },
      workspace: {
        listTaskBranches: async () => [
          { branch: "inf/closed", taskId: "closed1" },
          { branch: "inf/live", taskId: "live1" },
          { branch: "inf/other-apps", taskId: "never-recorded" },
        ],
        retireTaskBranch: async (_dir: string, branch: string) => {
          retired.push(branch);
          return { outcome: "deleted" };
        },
      },
    },
  } as unknown as CrewCore;

  expect(await retireLeftoverBranches(core)).toEqual([]);
  expect(retired).toEqual(["inf/closed"]);
});
