import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  operation,
  regenerate,
  takeGenerated,
  unmerged,
} from "../scripts/encephalon/sync-generated.ts";
import { scratchDir } from "./helpers/scratchDirs";

/**
 * The generated-file step (docs/encephalon/2-fork-and-workflow.md, "Generated files"). Each case builds a
 * real git repository in a scratch folder, opens a merge or a rebase that clashes in a generated file
 * and in a hand-written one, and checks what the take phase resolves and what it leaves. The
 * regenerate phase runs fixture generators, never the project's own.
 */

const IDENTITY = [
  "-c",
  "user.name=Sync test",
  "-c",
  "user.email=sync@example.invalid",
  "-c",
  "commit.gpgsign=false",
];

function git(cwd: string, ...args: string[]): string {
  const ran = spawnSync("git", [...IDENTITY, ...args], { cwd, encoding: "utf8" });
  if (ran.status !== 0) throw new Error(`git ${args.join(" ")}: ${ran.stderr}`);
  return ran.stdout.trim();
}

function write(cwd: string, files: Record<string, string>): void {
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(cwd, path)), { recursive: true });
    writeFileSync(join(cwd, path), text);
  }
}

function commit(cwd: string, files: Record<string, string>, message: string): void {
  write(cwd, files);
  git(cwd, "add", "-A");
  git(cwd, "commit", "-q", "-m", message);
}

/** The operation a test has stopped on a conflict; a test with none to read has failed. */
function operationOf(root: string) {
  const op = operation(root);
  if (!op) throw new Error("no merge or rebase is stopped on a conflict");
  return op;
}

/** A repository whose .gitattributes marks gen/ as generated, with one commit on main. */
function repository(): string {
  const root = scratchDir("sync-generated-");
  git(root, "init", "-q", "-b", "main");
  commit(
    root,
    {
      ".gitattributes": "gen/** linguist-generated\n",
      "gen/out.json": '{"version": 1}\n',
      "src/hand.ts": "export const hand = 1;\n",
    },
    "base",
  );
  return root;
}

describe("the generated-file step's take phase", () => {
  it("takes the merged-in side of a generated clash and leaves the hand-written one", () => {
    const root = repository();
    git(root, "checkout", "-q", "-b", "release");
    commit(
      root,
      {
        "gen/out.json": '{"version": 2, "from": "release"}\n',
        "src/hand.ts": "export const hand = 2;\n",
      },
      "release",
    );
    git(root, "checkout", "-q", "main");
    commit(
      root,
      {
        "gen/out.json": '{"version": 1, "from": "main"}\n',
        "src/hand.ts": "export const hand = 3;\n",
      },
      "main",
    );
    const merged = spawnSync("git", [...IDENTITY, "merge", "--no-edit", "release"], {
      cwd: root,
      encoding: "utf8",
    });
    expect(merged.status).not.toBe(0);

    const op = operation(root);
    expect(op).toEqual({ kind: "merge", incomingStage: 3 });
    const result = takeGenerated(root, operationOf(root));

    expect(result).toEqual({ taken: ["gen/out.json"], left: [] });
    expect(readFileSync(join(root, "gen/out.json"), "utf8")).toBe(
      '{"version": 2, "from": "release"}\n',
    );
    expect(unmerged(root)).toEqual(["src/hand.ts"]);
  });

  it("takes main's side during a rebase onto main, where the replayed commit is theirs", () => {
    const root = repository();
    git(root, "checkout", "-q", "-b", "work");
    commit(
      root,
      {
        "gen/out.json": '{"version": 1, "from": "work"}\n',
        "src/hand.ts": "export const hand = 5;\n",
      },
      "work",
    );
    git(root, "checkout", "-q", "main");
    commit(
      root,
      {
        "gen/out.json": '{"version": 2, "from": "main"}\n',
        "src/hand.ts": "export const hand = 6;\n",
      },
      "main moves",
    );
    git(root, "checkout", "-q", "work");
    const rebased = spawnSync("git", [...IDENTITY, "rebase", "main"], {
      cwd: root,
      encoding: "utf8",
    });
    expect(rebased.status).not.toBe(0);

    const op = operation(root);
    expect(op).toEqual({ kind: "rebase", incomingStage: 2 });
    const result = takeGenerated(root, operationOf(root));

    expect(result).toEqual({ taken: ["gen/out.json"], left: [] });
    expect(readFileSync(join(root, "gen/out.json"), "utf8")).toBe(
      '{"version": 2, "from": "main"}\n',
    );
    expect(unmerged(root)).toEqual(["src/hand.ts"]);
  });

  it("leaves a generated file the incoming side deleted, unmerged and unguessed", () => {
    const root = repository();
    git(root, "checkout", "-q", "-b", "release");
    git(root, "rm", "-q", "gen/out.json");
    git(root, "commit", "-q", "-m", "release drops the file");
    git(root, "checkout", "-q", "main");
    commit(root, { "gen/out.json": '{"version": 9}\n' }, "main edits it");
    const merged = spawnSync("git", [...IDENTITY, "merge", "--no-edit", "release"], {
      cwd: root,
      encoding: "utf8",
    });
    expect(merged.status).not.toBe(0);

    const result = takeGenerated(root, operationOf(root));

    expect(result).toEqual({ taken: [], left: ["gen/out.json"] });
    expect(unmerged(root)).toEqual(["gen/out.json"]);
  });

  it("reads the marks from HEAD, so a release's own .gitattributes cannot pick the files taken", () => {
    const root = repository();
    git(root, "checkout", "-q", "-b", "release");
    commit(
      root,
      {
        ".gitattributes": "gen/** linguist-generated\nsrc/** linguist-generated\n",
        "src/hand.ts": "export const hand = 7;\n",
      },
      "release marks src as generated",
    );
    git(root, "checkout", "-q", "main");
    commit(root, { "src/hand.ts": "export const hand = 8;\n" }, "main edits src");
    const merged = spawnSync("git", [...IDENTITY, "merge", "--no-edit", "release"], {
      cwd: root,
      encoding: "utf8",
    });
    expect(merged.status).not.toBe(0);

    const result = takeGenerated(root, operationOf(root));

    expect(result).toEqual({ taken: [], left: [] });
    expect(unmerged(root)).toEqual(["src/hand.ts"]);
    expect(readFileSync(join(root, "src/hand.ts"), "utf8")).toContain("<<<<<<<");
  });

  it("finds no operation outside a merge or a rebase", () => {
    expect(operation(repository())).toBeNull();
  });
});

describe("the generated-file step's regenerate phase", () => {
  it("stages what a generator wrote to generated files", async () => {
    const root = repository();
    const generator = join(scratchDir("sync-generator-"), "write-generated.mjs");
    writeFileSync(
      generator,
      'import { writeFileSync } from "node:fs";\nwriteFileSync("gen/out.json", "{\\"version\\": 3}\\n");\n',
    );

    const result = await regenerate(root, [generator], {});

    expect(result).toEqual({ staged: ["gen/out.json"] });
    expect(git(root, "diff", "--cached", "--name-only")).toBe("gen/out.json");
  });

  it("refuses a generator that writes a file the project does not mark generated, and stages nothing", async () => {
    const root = repository();
    const generator = join(scratchDir("sync-generator-"), "write-hand.mjs");
    writeFileSync(
      generator,
      'import { writeFileSync } from "node:fs";\nwriteFileSync("src/hand.ts", "export const hand = 4;\\n");\n',
    );

    await expect(regenerate(root, [generator], {})).rejects.toThrow(
      /not marked generated: src\/hand\.ts/,
    );
    expect(git(root, "diff", "--cached", "--name-only")).toBe("");
  });
});
