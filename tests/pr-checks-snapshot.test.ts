import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { snapshotCheckout } from "../scripts/check-changed.ts";
import { scratchDir } from "./helpers/scratchDirs";

// Intent: PERS-57's fix 1 - the checks that read commits (release notes, languages on main) must see the edits
// no commit holds yet, which is the state a crewmate runs the check before every push in.
vi.setConfig({ testTimeout: 15_000 });

describe("snapshotCheckout", () => {
  const git = (cwd: string, ...args: string[]) =>
    execFileSync("git", args, {
      cwd,
      encoding: "utf8",
      env: {
        ...process.env,
        GIT_AUTHOR_NAME: "t",
        GIT_AUTHOR_EMAIL: "t@t",
        GIT_COMMITTER_NAME: "t",
        GIT_COMMITTER_EMAIL: "t@t",
      },
    }).trim();

  it("holds a file no commit has yet, on top of HEAD, and leaves the working copy and its history alone", () => {
    const repo = scratchDir("pr-checks-snapshot-");
    git(repo, "init", "-q", "-b", "main");
    mkdirSync(join(repo, "node_modules"));
    writeFileSync(join(repo, "a.txt"), "one\n");
    git(repo, "add", "a.txt");
    git(repo, "commit", "-q", "-m", "first");
    const head = git(repo, "rev-parse", "HEAD");
    writeFileSync(join(repo, "release-notes-missing.md"), "edited, not committed\n");
    git(repo, "add", "-A");
    const tree = git(repo, "write-tree");

    const snapshot = snapshotCheckout(tree, repo);
    try {
      expect(readFileSync(join(snapshot.dir, "release-notes-missing.md"), "utf8")).toBe(
        "edited, not committed\n",
      );
      expect(git(snapshot.dir, "rev-parse", "HEAD^")).toBe(head);
      expect(snapshot.commit).toBe(git(snapshot.dir, "rev-parse", "HEAD"));
      expect(existsSync(join(snapshot.dir, "node_modules"))).toBe(true);
    } finally {
      snapshot.remove();
    }
    expect(existsSync(snapshot.dir)).toBe(false);
    expect(git(repo, "rev-parse", "HEAD")).toBe(head);
    expect(git(repo, "worktree", "list")).not.toContain("check-changed-snapshot");
  });

  it("is HEAD itself for a working copy with nothing uncommitted", () => {
    const repo = scratchDir("pr-checks-snapshot-");
    git(repo, "init", "-q", "-b", "main");
    mkdirSync(join(repo, "node_modules"));
    writeFileSync(join(repo, "a.txt"), "one\n");
    git(repo, "add", "a.txt");
    git(repo, "commit", "-q", "-m", "first");
    const snapshot = snapshotCheckout(git(repo, "rev-parse", "HEAD^{tree}"), repo);
    try {
      expect(git(snapshot.dir, "rev-parse", "HEAD")).toBe(git(repo, "rev-parse", "HEAD"));
    } finally {
      snapshot.remove();
    }
  });

  it("uses the commit it is given and makes none of its own", () => {
    const repo = scratchDir("pr-checks-snapshot-");
    git(repo, "init", "-q", "-b", "main");
    mkdirSync(join(repo, "node_modules"));
    writeFileSync(join(repo, "a.txt"), "one\n");
    git(repo, "add", "a.txt");
    git(repo, "commit", "-q", "-m", "first");
    writeFileSync(join(repo, "b.txt"), "two\n");
    git(repo, "add", "-A");
    const tree = git(repo, "write-tree");
    const given = git(repo, "commit-tree", tree, "-p", "HEAD", "-m", "a commit made before");
    const before = git(repo, "count-objects", "-v");
    const snapshot = snapshotCheckout(tree, repo, given);
    try {
      expect(snapshot.commit).toBe(given);
      expect(git(snapshot.dir, "rev-parse", "HEAD")).toBe(given);
      expect(git(repo, "count-objects", "-v")).toBe(before);
    } finally {
      snapshot.remove();
    }
  });

  // PERS-57 fix 1, the PS5 proof: the process that waits for its place counts the reached files in a child that
  // exits, not in itself.
  it("counts the reached files in a short-lived child that prints a bare number and starts no check", () => {
    const printed = execFileSync(
      process.execPath,
      ["scripts/check-changed.ts", "--reach-count", "HEAD", "HEAD"],
      { encoding: "utf8" },
    );
    expect(printed).toBe("0\n");
  });
});
