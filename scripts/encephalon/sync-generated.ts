import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { BATCH_GENERATOR_ARGUMENTS, BATCH_GENERATORS, notGenerated } from "../batch-regenerate.ts";

/**
 * Rebuilds the generated files after a merge of main into a branch, or a rebase onto main
 * (docs/encephalon/2-fork-and-workflow.md, "Generated files"). Upstream's batch did this with
 * scripts/batch-regenerate.ts; Encephalon's merges and rebases never ran it, so a clash in a
 * generated file was resolved by hand. Two phases:
 *
 *   take        every conflicting file marked linguist-generated takes the incoming side: the
 *               merged-in branch in a merge (theirs), main in a rebase (ours). Git only; it runs
 *               no code from the tree.
 *   regenerate  once no conflict is left, the batch's generators run on the tree and the files
 *               they change, which must all be marked generated, are staged. It runs code from the
 *               tree it is given, so it never runs on a release's tree on this computer while the
 *               upstream sync rule forbids that.
 *
 * Run from the working copy in the middle of the merge or rebase:
 *
 *   node scripts/encephalon/sync-generated.ts [--take-only]
 *
 * Exit 0: nothing is left to resolve and the files are regenerated and staged (with --take-only,
 * nothing is regenerated). Exit 2: conflicts are left, resolve them by hand and run it again.
 * Exit 1: refused or failed. --take-only stops after the take phase; the upstream sync uses it
 * while the sync rule forbids running a release's code on this computer.
 */

const ROOT_SCRIPT_FILE = fileURLToPath(import.meta.url);

export type Operation = { kind: "merge" | "rebase"; incomingStage: 2 | 3 };

/** The git operation in progress, and the conflict stage that holds the incoming side, or null. */
export function operation(root: string): Operation | null {
  const gitDir = git(root, ["rev-parse", "--path-format=absolute", "--git-dir"]).trim();
  if (existsSync(join(gitDir, "MERGE_HEAD"))) return { kind: "merge", incomingStage: 3 };
  if (existsSync(join(gitDir, "rebase-merge")) || existsSync(join(gitDir, "rebase-apply")))
    return { kind: "rebase", incomingStage: 2 };
  return null;
}

/** The conflicting files, as git lists them now. */
export function unmerged(root: string): string[] {
  return git(root, ["diff", "--name-only", "--diff-filter=U", "-z"]).split("\0").filter(Boolean);
}

export type TakeResult = { taken: string[]; left: string[] };

/**
 * Takes the incoming side for every conflicting generated file that has that side. A file the
 * incoming side deleted (or the base side only) has no incoming side to take; it stays unmerged
 * and is reported in `left`, never guessed at.
 */
export function takeGenerated(root: string, op: Operation): TakeResult {
  const conflicts = unmerged(root);
  const generated = conflicts.filter((file) => !notGenerated(root, [file]).includes(file));
  const taken: string[] = [];
  const left: string[] = [];
  for (const file of generated) {
    if (!stagesOf(root, file).includes(op.incomingStage)) {
      left.push(file);
      continue;
    }
    git(root, ["checkout", op.kind === "merge" ? "--theirs" : "--ours", "--", file]);
    git(root, ["add", "--", file]);
    taken.push(file);
  }
  return { taken, left };
}

/** The conflict stages git holds for a file: 1 base, 2 ours, 3 theirs. */
function stagesOf(root: string, file: string): number[] {
  return git(root, ["ls-files", "-u", "-z", "--", file])
    .split("\0")
    .filter(Boolean)
    .map((entry) => Number(entry.split(" ")[2]?.split("\t")[0]));
}

export type RegenerateResult = { staged: string[] };

/**
 * Runs the generators on the tree and stages what they changed. Refuses when the tree holds
 * unstaged or untracked changes before the run, since the files it stages must be the generators'
 * alone, and when a generator changes a file the project does not mark generated.
 */
export function regenerate(
  root: string,
  generators: readonly string[] = BATCH_GENERATORS,
  args: Partial<Record<string, readonly string[]>> = BATCH_GENERATOR_ARGUMENTS,
): RegenerateResult {
  const before = changed(root);
  if (before.length > 0)
    throw new Refusal(
      `The working copy has changes that are not staged, so the regenerated files could not be told apart: ${before.join(", ")}. Stage or stash them, then run this again.`,
    );
  for (const script of generators)
    execFileSync(process.execPath, [script, ...(args[script] ?? [])], { cwd: root, stdio: "inherit" });
  const files = changed(root);
  if (files.length === 0) return { staged: [] };
  const outside = notGenerated(root, files);
  if (outside.length > 0)
    throw new Refusal(
      `A generator changed a file not marked generated: ${outside.join(", ")}. Mark it generated in .gitattributes or keep the generator to files that are. Nothing was staged.`,
    );
  git(root, ["add", "--", ...files]);
  return { staged: files };
}

/** Unstaged and untracked changes, as the tree holds them now. */
function changed(root: string): string[] {
  const modified = git(root, ["diff", "--name-only", "-z"]).split("\0").filter(Boolean);
  const untracked = git(root, ["ls-files", "--others", "--exclude-standard", "-z"]).split("\0").filter(Boolean);
  return [...modified, ...untracked];
}

class Refusal extends Error {}

function git(root: string, args: string[]): string {
  return execFileSync("git", ["-C", root, ...args], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
    maxBuffer: 64 * 1024 * 1024,
  });
}

function main(): number {
  const root = git(process.cwd(), ["rev-parse", "--show-toplevel"]).trim();
  const op = operation(root);
  if (!op) {
    console.error("Not in a merge or a rebase: run this while the merge or rebase is stopped on a conflict.");
    return 1;
  }
  const takeOnly = process.argv.includes("--take-only");
  const { taken, left } = takeGenerated(root, op);
  console.log(`Took the ${op.kind === "merge" ? "merged-in" : "main"} side of ${taken.length} generated file(s).`);
  const conflicts = unmerged(root);
  if (conflicts.length > 0) {
    console.log(`Still conflicting, resolve by hand, then run this again: ${conflicts.join(", ")}`);
    if (left.length > 0) console.log(`One side deleted, so not taken: ${left.join(", ")}`);
    return 2;
  }
  if (takeOnly) {
    console.log("Take only: the generated files are not regenerated here.");
    return 0;
  }
  const { staged } = regenerate(root);
  console.log(
    staged.length === 0
      ? "The generated files agree with the sources; nothing to regenerate."
      : `Regenerated and staged ${staged.length} file(s): ${staged.join(", ")}. Continue the merge or rebase to commit them.`,
  );
  return 0;
}

if (process.argv[1] === ROOT_SCRIPT_FILE) {
  try {
    process.exitCode = main();
  } catch (error) {
    if (error instanceof Refusal) {
      console.error(error.message);
      process.exitCode = 1;
    } else throw error;
  }
}
