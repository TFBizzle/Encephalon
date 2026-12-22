import { execFileSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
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
  // exits, not in itself, and the place it asks for follows that count.
  it("counts in a child the files unit-repeats selects for the same change, and starts no check", () => {
    // The scripts diff and select in the checkout they live in, so the change is made there: a commit on top of
    // HEAD that edits one existing test file, written through a private index so no ref, file or index moves.
    const root = process.cwd();
    const edited = "tests/pr-checks.test.ts";
    const index = join(scratchDir("pr-checks-reach-count-"), "index");
    const gitHere = (args: string[], input?: string) =>
      execFileSync("git", args, {
        cwd: root,
        encoding: "utf8",
        input,
        env: {
          ...process.env,
          GIT_INDEX_FILE: index,
          GIT_AUTHOR_NAME: "t",
          GIT_AUTHOR_EMAIL: "t@t",
          GIT_COMMITTER_NAME: "t",
          GIT_COMMITTER_EMAIL: "t@t",
        },
      }).trim();
    gitHere(["read-tree", "HEAD"]);
    const blob = gitHere(
      ["hash-object", "-w", "--stdin"],
      `${readFileSync(join(root, edited), "utf8")}\n`,
    );
    gitHere(["update-index", "--cacheinfo", `100644,${blob},${edited}`]);
    const changed = gitHere([
      "commit-tree",
      gitHere(["write-tree"]),
      "-p",
      "HEAD",
      "-m",
      "a test edited",
    ]);

    const run = (script: string, ...args: string[]) =>
      execFileSync(process.execPath, [join(root, "scripts", script), ...args], {
        cwd: root,
        encoding: "utf8",
      });
    const selected = run("unit-repeats.ts", "--reach", "--base", "HEAD", "--head", changed)
      .split("\n")
      .filter((line) => line.startsWith("- `"));
    expect(selected).toContain(`- \`${edited}\``);
    expect(run("check-changed.ts", "--reach-count", "HEAD", changed)).toBe(`${selected.length}\n`);
    expect(run("check-changed.ts", "--reach-count", "HEAD", "HEAD")).toBe("0\n");
  });

  // PERS-57 fix 1, replaying ENCE-368/517 on a Mac: the merged copy of the release-notes script ran from a path
  // behind the /var symlink and exited 0 without reading anything, so the missing note passed locally.
  it("checks the branch merged onto main out at a resolved path, so a script run from it sees itself as the entry point", () => {
    const repo = scratchDir("pr-checks-merged-");
    git(repo, "init", "-q", "-b", "main");
    writeFileSync(join(repo, "a.txt"), "one\n");
    git(repo, "add", "-A");
    git(repo, "commit", "-q", "-m", "one");
    git(repo, "checkout", "-q", "-b", "branch");
    writeFileSync(join(repo, "b.txt"), "two\n");
    git(repo, "add", "-A");
    git(repo, "commit", "-q", "-m", "two");
    git(repo, "checkout", "-q", "main");
    writeFileSync(join(repo, "c.txt"), "three\n");
    git(repo, "add", "-A");
    git(repo, "commit", "-q", "-m", "three");
    git(repo, "checkout", "-q", "branch");

    const real = scratchDir("pr-checks-real-tmp-");
    const link = join(scratchDir("pr-checks-link-"), "tmp");
    symlinkSync(real, link);
    const out = execFileSync(
      "bash",
      [
        "-c",
        `source "${join(process.cwd(), "scripts/merged-onto-main.sh")}"; merged_onto_main main x; echo "$MERGED"; (cd "$MERGED" && pwd -P); git worktree remove --force "$MERGED"`,
      ],
      { cwd: repo, encoding: "utf8", env: { ...process.env, TMPDIR: link, RUNNER_TEMP: "" } },
    )
      .trim()
      .split("\n");
    expect(out[0]).toBe(out[1]);
    expect(out[0]?.startsWith(realpathSync(real))).toBe(true);
  });
});
