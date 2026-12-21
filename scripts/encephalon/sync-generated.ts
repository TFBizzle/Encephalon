import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * Keeps the generated files in step after a merge of main into a branch, or a rebase onto main
 * (docs/encephalon/2-fork-and-workflow.md, "Generated files"). Two phases:
 *
 *   take        every conflicting file that HEAD's .gitattributes marks linguist-generated takes
 *               the incoming side: the merged-in branch in a merge (theirs), main in a rebase onto
 *               main (ours). Git only: it loads no module from the tree.
 *   regenerate  once no conflict is left, the batch's generators (scripts/batch-regenerate.ts) run
 *               on the tree, and the files they change, all of which must be marked generated, are
 *               staged.
 *
 * Run from the working copy:
 *
 *   node scripts/encephalon/sync-generated.ts [--take-only]
 *
 * With a merge or rebase stopped on a conflict, both phases run; with none in progress, only the
 * regenerate phase runs, so a crewmate can run it after the merge or rebase went through. Exit 0:
 * done. Exit 2: conflicts are left, resolve them by hand and run it again. Exit 1: refused or
 * failed. --take-only stops after the take phase and never regenerates: the upstream sync runs it
 * from a copy taken from origin/main, since the sync rule forbids running a release's code here.
 */

const SCRIPT_FILE = fileURLToPath(import.meta.url);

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
 * Takes the incoming side for every conflicting file that HEAD's .gitattributes marks generated.
 * A file the incoming side deleted has no incoming side to take; it stays unmerged and is listed
 * in `left`, never guessed at. The marks come from HEAD, not the merged index: a merge's own
 * .gitattributes can be the release's, and the release must not pick which files Encephalon keeps.
 */
export function takeGenerated(root: string, op: Operation): TakeResult {
  const conflicts = unmerged(root);
  const generated = generatedAtHead(root, conflicts);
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

/** The files of `files` that HEAD's .gitattributes marks linguist-generated, in one git call. */
function generatedAtHead(root: string, files: readonly string[]): string[] {
  if (files.length === 0) return [];
  const answer = git(root, ["check-attr", "-z", "--source=HEAD", "linguist-generated", "--", ...files]).split("\0");
  const generated: string[] = [];
  for (let at = 0; at + 2 < answer.length; at += 3) {
    const value = answer[at + 2];
    if (value === "set" || value === "true") generated.push(answer[at] as string);
  }
  return generated;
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
 * alone, and when a generator changes a file the project does not mark generated. The batch module
 * is loaded here and only here, so the take phase never loads code from the tree.
 */
export async function regenerate(
  root: string,
  generators?: readonly string[],
  args?: Partial<Record<string, readonly string[]>>,
): Promise<RegenerateResult> {
  const batch = await import("../batch-regenerate.ts");
  const scripts = generators ?? batch.BATCH_GENERATORS;
  const generatorArgs: Partial<Record<string, readonly string[]>> = args ?? batch.BATCH_GENERATOR_ARGUMENTS;
  const before = changed(root);
  if (before.length > 0)
    throw new Refusal(
      `The working copy has changes that are not staged, so the regenerated files could not be told apart: ${before.join(", ")}. Stage or stash them, then run this again.`,
    );
  for (const script of scripts)
    execFileSync(process.execPath, [script, ...(generatorArgs[script] ?? [])], { cwd: root, stdio: "inherit" });
  const files = changed(root);
  if (files.length === 0) return { staged: [] };
  const outside = batch.notGenerated(root, files);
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

async function main(): Promise<number> {
  const root = git(process.cwd(), ["rev-parse", "--show-toplevel"]).trim();
  const takeOnly = process.argv.includes("--take-only");
  const op = operation(root);
  if (!op) {
    if (takeOnly) {
      console.error("--take-only needs a merge or rebase stopped on a conflict; none is in progress.");
      return 1;
    }
    const { staged } = await regenerate(root);
    console.log(
      staged.length === 0
        ? "No merge or rebase in progress; the generated files agree with the sources."
        : `No merge or rebase in progress; regenerated and staged ${staged.length} file(s): ${staged.join(", ")}.`,
    );
    return 0;
  }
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
  const { staged } = await regenerate(root);
  console.log(
    staged.length === 0
      ? "The generated files agree with the sources; nothing to regenerate."
      : `Regenerated and staged ${staged.length} file(s): ${staged.join(", ")}. Continue the merge or rebase to commit them.`,
  );
  return 0;
}

if (process.argv[1] === SCRIPT_FILE) {
  main().then(
    (code) => {
      process.exitCode = code;
    },
    (error: unknown) => {
      if (error instanceof Refusal) {
        console.error(error.message);
        process.exitCode = 1;
      } else throw error;
    },
  );
}
