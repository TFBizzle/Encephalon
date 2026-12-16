import { mkdirSync } from "node:fs";
import { join } from "node:path";
import type { TaskStatus } from "@shared/tasks";
import { expect, it } from "vitest";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import type { TaskWorkspaceState } from "../storage/taskRecordTypes";
import type { CrewCore } from "./crewCore";
import { retireLeftoverBranches } from "./leftoverBranches";

type Kind = {
  name: string;
  record?: { status: TaskStatus; workspaceState: TaskWorkspaceState };
  goes: boolean;
};

// Each fate is typed from docs/task-record.md, "Fleet hygiene": a leftover
// branch goes unless a live task explains it or this app has no record of it.
const KINDS: readonly Kind[] = [
  { name: "no-record", goes: false },
  { name: "open-none", record: { status: "open", workspaceState: "none" }, goes: true },
  { name: "open-present", record: { status: "open", workspaceState: "present" }, goes: false },
  { name: "open-removed", record: { status: "open", workspaceState: "removed" }, goes: true },
  { name: "active-none", record: { status: "active", workspaceState: "none" }, goes: false },
  { name: "active-present", record: { status: "active", workspaceState: "present" }, goes: false },
  { name: "active-removed", record: { status: "active", workspaceState: "removed" }, goes: false },
  { name: "done-none", record: { status: "done", workspaceState: "none" }, goes: true },
  { name: "done-present", record: { status: "done", workspaceState: "present" }, goes: false },
  { name: "done-removed", record: { status: "done", workspaceState: "removed" }, goes: true },
  { name: "dropped-none", record: { status: "dropped", workspaceState: "none" }, goes: true },
  {
    name: "dropped-present",
    record: { status: "dropped", workspaceState: "present" },
    goes: false,
  },
  { name: "dropped-removed", record: { status: "dropped", workspaceState: "removed" }, goes: true },
];

function listsUpToThree(): Kind[][] {
  const lists: Kind[][] = [[]];
  for (const a of KINDS) {
    lists.push([a]);
    for (const b of KINDS) {
      lists.push([a, b]);
      for (const c of KINDS) lists.push([a, b, c]);
    }
  }
  return lists;
}

// ENCE-61 row 2: two apps that keep one repository folder mark task branches
// the same way, so a branch this app has no record of is the other app's.
it("leaves a branch whose task this app has no record of, in every list of up to three branches", async () => {
  const workspaceDir = scratchDir("leftover-branches-");
  mkdirSync(join(workspaceDir, ".git"));
  const lists = listsUpToThree();
  expect(lists).toHaveLength(2380);

  for (const list of lists) {
    const branches = list.map((kind, at) => ({
      branch: `inf/${at}-${kind.name}`,
      taskId: `task-${at}`,
      kind,
    }));
    const retired: string[] = [];
    const core = {
      options: {
        paths: { defaultWorkspaceDir: workspaceDir },
        repos: { list: () => [] },
        tasks: {
          get: (id: string) => branches.find((branch) => branch.taskId === id)?.kind.record,
        },
        workspace: {
          listTaskBranches: async () => branches.map(({ branch, taskId }) => ({ branch, taskId })),
          retireTaskBranch: async (_dir: string, branch: string) => {
            retired.push(branch);
            return { outcome: "removed" };
          },
        },
      },
    } as unknown as CrewCore;

    expect(await retireLeftoverBranches(core)).toEqual([]);
    expect(retired).toEqual(
      branches.filter((branch) => branch.kind.goes).map((branch) => branch.branch),
    );
  }
});
