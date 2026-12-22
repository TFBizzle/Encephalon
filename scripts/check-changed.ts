import { execFileSync, spawn } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, matchesGlob, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { batchBase } from "./affected-phone.ts";
import { checkCommands } from "./check.ts";
import { writeCompiledMessages } from "./generate-messages.ts";
import {
  checkChangedLanes,
  checkChangedNeeds,
  HEAVY_RUN_NEEDS,
  ownHoldPayload,
  passHold,
  takeHeavyRunPlace,
  thisRun,
  unitRepeatsNeeds,
  type HeavyRunNeeds,
} from "./heavy-run-place.ts";
import { changedPaths } from "./affected-probes.ts";
import { jobCores, jobMemory } from "./job-cores.ts";
import { selectLinuxReach } from "./unit-repeats.ts";
import { CODE_CHECKS_STEPS, HOSTED_ONLY, runCommand, SHARED_CHECKS, type SharedCheck } from "./pr-checks.ts";
import { rebaseRecheck, recordProof, workingTree } from "./rebase-recheck.ts";

/**
 * The quick check a crewmate runs before every push (INF-2588's report, fix 1;
 * INF-2674's typecheck fix; INF-2970's fix to run the pull request check's
 * lints here too): Biome on only the files this branch changed, the adherence
 * lint on its renderer files, every node script `pnpm check` runs (the
 * project lints and the generated-file checks), the release-notes check the
 * pull request runs first, the size headroom, the phone contract flag, and the whole-project
 * typecheck. Each step measures from the base the branch check would
 * (`changeBase`). After a rebase that brought in only others' changes since its
 * last pass it re-checks only what that rebase changed (`rebase-recheck.ts`).
 * Together they take
 * seconds, so they run side by side, as many at once as the job has cores and
 * the computer's memory holds (`quickCheckLanes`), and print in order. It is
 * not gated by CI mode, so the Mac mini can
 * run it; the full lint and the typecheck also stay in the branch check's
 * `code-checks` job (INF-2074, docs/testing.md "Where the heavy checks
 * run").
 */
// Its stderr rides a failure's message, so a probe that misses prints nothing.
const git = (args: string[], cwd?: string) =>
  execFileSync("git", args, {
    cwd,
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
    stdio: ["ignore", "pipe", "pipe"],
  }).trim();

/**
 * The commit the branch grew from: its merge base with main, or HEAD's own
 * commit in a checkout with no main to compare with, such as the main
 * check's one-commit checkout of a push, where nothing is committed since.
 */
export function baseRef(cwd?: string): string {
  for (const ref of ["origin/main", "main"]) {
    try {
      return git(["merge-base", "HEAD", ref], cwd);
    } catch {
    }
  }
  return git(["rev-parse", "HEAD"], cwd);
}

/**
 * How long the listing of origin's batch and practice versions may take. It
 * answers in about a second; a network that never answers must not hold the
 * check before every push.
 */
const LIST_TIMEOUT_MS = 10_000;

/**
 * The batch branches' and practice versions' commits origin lists, or why it
 * could not list them. The fetch the batch line names for a practice version,
 * `git fetch origin refs/infinitary/practice/<id>`, keeps no ref of it, so
 * only origin can say a commit is one, as it does for the branch check's
 * `Find the change's base` step.
 */
export function listedVersions(cwd?: string): { versions: string[] } | { unread: string } {
  try {
    const listed = execFileSync(
      "git",
      ["ls-remote", "origin", "refs/heads/infinitary-batch/*", "refs/infinitary/practice/*"],
      {
        cwd,
        encoding: "utf8",
        env: { ...process.env, GIT_TERMINAL_PROMPT: "0" },
        stdio: ["ignore", "pipe", "pipe"],
        timeout: LIST_TIMEOUT_MS,
      },
    );
    return { versions: listed.split("\n").map((line) => line.split("\t")[0] ?? "").filter(Boolean) };
  } catch (error) {
    const { stderr, message } = error as { stderr?: string; message?: string };
    const said = `${stderr ?? ""}`.trim() || message || String(error);
    return { unread: said.split("\n").find(Boolean) ?? said };
  }
}

/**
 * The commit every step measures from, as the branch check's `Find the change's
 * base` step finds it (docs/testing.md, "A pushed branch"): where the branch
 * left main, or the newest batch or practice version the branch holds that
 * holds that commit, so a branch rebuilt on one is judged on its own commits
 * alone. `baseRef` stays the merge base for the other scripts that call it: in
 * a checkout of a batch version itself, the batch branch's ref would make the
 * base the very version checked. GitHub's record of earlier batch versions
 * needs a run's token, so it is not read here.
 */
export function changeBase(cwd?: string): { base: string; batch?: string; unread?: string } {
  const left = baseRef(cwd);
  // No version can sit between a branch with no commit of its own and main.
  if (left === git(["rev-parse", "HEAD"], cwd)) return { base: left };
  const listed = listedVersions(cwd);
  const found = batchBase(left, "HEAD", (args) => git(args, cwd), undefined, "versions" in listed ? listed.versions : []);
  return "unread" in listed ? { ...found, unread: listed.unread } : found;
}

/** Files that exist now and differ from the branch's base, committed or not. */
export function changedFiles(base = baseRef()): string[] {
  const tracked = git(["diff", "--name-only", "--diff-filter=ACMR", base]).split("\n");
  const untracked = git(["ls-files", "--others", "--exclude-standard"]).split("\n");
  return [...new Set([...tracked, ...untracked])].filter(Boolean);
}

/**
 * The languages Biome formats and lints; any other file Biome skips, as
 * `--files-ignore-unknown=true` says. Markdown is absent on purpose: Biome
 * checks 0 of a changed `.md` though its `files.includes` lists `*.md`.
 */
const BIOME_EXTENSIONS = /\.(?:[cm]?[jt]sx?|jsonc?|css|html)$/;

/**
 * The changed files a full check's lint reads: those Biome checks (its
 * `files.includes` globs, read from biome.json so they cannot drift, and a
 * language it knows) and the renderer files the adherence lint reads. Only
 * these size the place: a change of many docs, workflows or images lints a
 * handful of files (INF-11058's review, fix 2). A `!` glob excludes, as in Biome.
 */
export function lintedFiles(files: readonly string[], includes: readonly string[]): string[] {
  const allowed = includes.filter((glob) => !glob.startsWith("!"));
  const excluded = includes.filter((glob) => glob.startsWith("!")).map((glob) => glob.slice(1));
  const read = (file: string) =>
    BIOME_EXTENSIONS.test(file) &&
    allowed.some((glob) => matchesGlob(file, glob)) &&
    !excluded.some((glob) => matchesGlob(file, glob) || matchesGlob(file, `${glob}/**`));
  return files.filter((file) => read(file) || /^src\/renderer\/.*\.tsx?$/.test(file));
}

/**
 * The node scripts `pnpm check` runs after its whole-project Biome, read from
 * package.json (`checkCommands`) so a lint added there runs here too. `checks-mode.ts` is left
 * out: it is the CI-mode refusal this quick check exists to step around, and
 * so is the build of the catalogs' compiled modules, which runs first, before
 * the steps that read them start side by side.
 */
export function checkScripts(check: string): string[][] {
  return checkCommands(check)
    .filter(([program, script]) => program === "node" && script?.startsWith("scripts/"))
    .filter(([, script]) => script !== "scripts/checks-mode.ts")
    .filter(([, script, flag]) => !(script === "scripts/generate-messages.ts" && flag === "--compiled"))
    .map(([, ...args]) => args);
}

export interface Step {
  label: string;
  command: string;
  args: string[];
  /** Where it runs; the working copy when absent. */
  cwd?: string;
}

/**
 * Biome on every changed file, so Biome's own configuration picks which of
 * them it checks, as it does for the whole-project Biome in `pnpm check`: its
 * `files.includes` and the languages it knows. A list of extensions here
 * dropped .mjs sources, so a formatting slip in one passed this
 * check and failed the pull request's (INF-3297).
 */
export function biomeStep(files: string[]): Step | undefined {
  if (!files.length) return undefined;
  return {
    label: "biome",
    command: "pnpm",
    args: [
      "exec",
      "biome",
      "check",
      "--no-errors-on-unmatched",
      "--files-ignore-unknown=true",
      ...files,
    ],
  };
}

/**
 * How many files the tests a change reaches select, as CI's part steps select them, for the change from `base` to
 * the snapshot commit. A lockfile edit's package-level reach is left to CI's own count.
 */
export function reachedFileCount(base: string, head: string): number {
  const changed = changedPaths(base, head);
  return changed ? selectLinuxReach(changed).run.length : 0;
}

/**
 * The place the reached tests ask for: what `unitRepeatsNeeds` sizes for their files and the workers they start.
 * No file selected asks for nothing more than the quick steps.
 */
export function reachedTestsNeeds(files: number): HeavyRunNeeds | undefined {
  if (files === 0) return undefined;
  return unitRepeatsNeeds(files, REACH_WORKERS).needs;
}

/** The workers the reached tests start: one, so the run holds less beside the editor and agent on a small computer. */
const REACH_WORKERS = 1;

/**
 * Whether this check was started from inside a Vitest run. tests/checks-mode.test.ts runs the real `check:changed` in
 * the working copy and is itself one of the reached tests whenever this script changes, so a nested check that
 * started the reached tests would start that test again, without end.
 */
export function insideTests(env: NodeJS.ProcessEnv = process.env): boolean {
  return Boolean(env.VITEST);
}

/** The count the first process of a run passes to the payload it starts, so the selection runs once for the place. */
const REACH_FILES_ENV = "CHECK_CHANGED_REACH_FILES";

/**
 * The files the reached tests select, counted once for the run. The process that asks the load line for its place
 * counts in a short-lived child, because the selection leaves that process holding about 2 GiB while it only waits
 * for its payload; the payload reads the count the first process left in its environment.
 */
function reachFileCount(base: string, head: string): number {
  const passed = process.env[REACH_FILES_ENV];
  if (passed !== undefined) return Number(passed);
  const counted = Number(
    execFileSync(process.execPath, [fileURLToPath(import.meta.url), "--reach-count", base, head], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "inherit"],
    }).trim(),
  );
  process.env[REACH_FILES_ENV] = String(counted);
  return counted;
}

/** A step that prints as it goes, for the tests that read a changed file, which take minutes. */
function runStreaming(step: Step, env: NodeJS.ProcessEnv): Promise<boolean> {
  return new Promise((done) => {
    const child = spawn(step.command, step.args, { cwd: step.cwd, env, stdio: "inherit" });
    child.on("error", () => done(false));
    child.on("close", (status) => done(status === 0));
  });
}

function run(
  step: Step,
  env: NodeJS.ProcessEnv = process.env,
): Promise<{ step: Step; ok: boolean; output: string }> {
  return new Promise((done) => {
    const child = spawn(step.command, step.args, { cwd: step.cwd, env, stdio: ["ignore", "pipe", "pipe"] });
    let output = "";
    child.stdout.on("data", (chunk) => {
      output += chunk;
    });
    child.stderr.on("data", (chunk) => {
      output += chunk;
    });
    child.on("error", (error) => done({ step, ok: false, output: `${output}${error.message}\n` }));
    child.on("close", (status) => done({ step, ok: status === 0, output }));
  });
}

/**
 * The steps side by side, `atOnce` of them at a time, answered in the steps'
 * own order. Started all at once they are about thirty programs, the
 * typecheck among them, and they hold more memory than a small computer
 * has: on the two-processor Linux runner the kernel ended the largest test
 * beside the test that runs this command.
 */
export async function sideBySide<Result>(
  steps: readonly Step[],
  atOnce: number,
  start: (step: Step) => Promise<Result>,
): Promise<Result[]> {
  const results: Result[] = [];
  const waiting = [...steps.entries()];
  const lane = async () => {
    for (let next = waiting.shift(); next; next = waiting.shift())
      results[next[0]] = await start(next[1]);
  };
  await Promise.all(Array.from({ length: Math.max(1, atOnce) }, lane));
  return results;
}

/**
 * The memory one lane may need: room for the largest step, the typecheck
 * from a cold start, which peaked at 1.9 GB on an arm64 Linux guest and on a
 * Mac. Each generated-file check that loads the app through a Vite module
 * runner peaks near 0.9 GB, so a lane per core is not enough of a bound.
 */
export const LANE_MEMORY_BYTES = 2 * 1024 ** 3;

/**
 * How many steps run at once: one for each core the job has and for each
 * `LANE_MEMORY_BYTES` of the computer's memory, whichever gives fewer, and
 * always one. INF-5001: by cores alone the quick check ran eleven steps at once
 * on the compute Macs' Linux guests, which have 11 cores and 9 GB with no
 * swap. Beside the three files the integration cohort ran with
 * tests/checks-mode.test.ts, the guest ran out of memory, and the generated
 * contract's check stopped at Vite's 60-second module fetch.
 */
export function quickCheckLanes({ cores, memoryBytes }: { cores: number; memoryBytes: number }): number {
  return Math.max(1, Math.min(cores, Math.floor(memoryBytes / LANE_MEMORY_BYTES)));
}

/**
 * The steps that re-check a working copy after a rebase that brought in only
 * others' changes. A file of the branch's own whose content the rebase changed
 * gets every step a full check runs, since the project's own scripts read
 * files across the project and none says which it read. Otherwise the files
 * stand as the pass checked them, and only the typecheck runs: with the
 * compiler's saved state from that pass, it re-checks just the files the
 * rebase changed and the files that import them.
 */
export function recheckSteps(recheck: { moved: boolean; changed: readonly string[] }): "full" | "typecheck" | "none" {
  if (recheck.changed.length) return "full";
  return recheck.moved ? "typecheck" : "none";
}

/**
 * The ref the shared checks read as main's version. CI fetches origin's main for every run, so a copy that
 * kept a stale one would read older release-note and language rules than the batch will. A fetch that does
 * not answer in `LIST_TIMEOUT_MS` leaves the copy's own origin/main, and the line says so.
 */
export function freshMain(): { main: string; note?: string } {
  try {
    execFileSync("git", ["fetch", "--quiet", "origin", "main"], {
      env: { ...process.env, GIT_TERMINAL_PROMPT: "0" },
      stdio: ["ignore", "pipe", "pipe"],
      timeout: LIST_TIMEOUT_MS,
    });
    return { main: "origin/main" };
  } catch (error) {
    const { stderr, message } = error as { stderr?: string; message?: string };
    const said = `${stderr ?? ""}`.trim() || message || String(error);
    return { main: "origin/main", note: `could not fetch origin's main (${said.split("\n").find(Boolean) ?? said}), so the checks read the origin/main this copy holds` };
  }
}

/** The working copy's files, committed on top of HEAD without touching the index or any ref; HEAD itself when nothing is uncommitted. */
export function snapshotCommit(tree: string, cwd = process.cwd()): string {
  if (git(["rev-parse", "HEAD^{tree}"], cwd) === tree) return git(["rev-parse", "HEAD"], cwd);
  return execFileSync("git", ["commit-tree", tree, "-p", "HEAD", "-m", "check:changed snapshot"], {
    cwd,
    encoding: "utf8",
    env: {
      ...process.env,
      GIT_AUTHOR_NAME: process.env.GIT_AUTHOR_NAME ?? "check:changed",
      GIT_AUTHOR_EMAIL: process.env.GIT_AUTHOR_EMAIL ?? "check-changed@localhost",
      GIT_COMMITTER_NAME: process.env.GIT_COMMITTER_NAME ?? "check:changed",
      GIT_COMMITTER_EMAIL: process.env.GIT_COMMITTER_EMAIL ?? "check-changed@localhost",
    },
  }).trim();
}

/**
 * A checkout of the working copy's files, committed on top of HEAD, for the checks that read the branch's
 * commits or merge it onto main: they read HEAD, so without this the edits no commit holds yet (the state a
 * crewmate runs this check in) would pass them unread. A clean working copy needs no commit and uses HEAD.
 * `node_modules` is linked in for the language checks, which import the app's modules.
 */
export function snapshotCheckout(
  tree: string,
  cwd = process.cwd(),
  commit = snapshotCommit(tree, cwd),
): { dir: string; commit: string; remove(): void } {
  const parent = mkdtempSync(join(tmpdir(), "check-changed-snapshot-"));
  const dir = join(parent, "tree");
  git(["worktree", "add", "--quiet", "--detach", dir, commit], cwd);
  if (!existsSync(join(dir, "node_modules"))) symlinkSync(join(cwd, "node_modules"), join(dir, "node_modules"));
  return {
    dir,
    commit,
    remove() {
      try {
        git(["worktree", "remove", "--force", dir], cwd);
      } finally {
        rmSync(parent, { recursive: true, force: true });
      }
    },
  };
}

/** The steps for the shared pull request checks that are quick, started as CI's workflow steps start them. */
export function sharedSteps(
  checks: readonly SharedCheck[],
  refs: { main: string; base: string },
  snapshot: string | undefined,
): Step[] {
  return checks
    .filter((check) => !check.heavy)
    .map((check) => {
      const args = [
        "scripts/pr-checks.ts",
        "run",
        check.id,
        ...check.reads.flatMap((name) => (name === "part" ? [] : [`--${name}`, refs[name]])),
      ];
      return { label: check.label, command: "node", args, cwd: check.runsIn === "snapshot" ? snapshot : undefined };
    });
}

const TYPECHECK: Step = { label: "typecheck", command: "node", args: ["scripts/typecheck.ts", "--pretty"] };

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv[2] === "--reach-count") {
    console.log(reachedFileCount(process.argv[3] ?? "", process.argv[4] ?? ""));
    process.exit(0);
  }
  // Its own hold's payload is this script started again, after these lines were already said.
  const say = ownHoldPayload() ? () => {} : (line: string) => console.log(line);
  const { base, batch, unread } = changeBase();
  if (unread)
    say(
      `check:changed: could not list origin's batch and practice versions (${unread}), so only the batch branches this copy holds can move the base`,
    );
  if (batch)
    say(
      `check:changed: this branch is built on the batch or practice version ${batch.slice(0, 10)}, so every step measures from it, as the branch check does`,
    );
  const tree = workingTree();
  const recheck = process.argv.includes("--full")
    ? ({ kind: "full", reason: "--full asked for it" } as const)
    : rebaseRecheck(base, tree);
  const scope = recheck.kind === "rebase" ? recheckSteps(recheck) : "full";
  const all = changedFiles(base);
  // A rebase re-check lints only the files whose content the rebase changed.
  const files = recheck.kind === "rebase" ? recheck.changed : all;
  const renderer = files.filter((file) => /^src\/renderer\/.*\.tsx?$/.test(file));
  const scripts = JSON.parse(readFileSync("package.json", "utf8")).scripts as Record<string, string>;
  say(`check:changed: ${all.length} changed file(s)`);
  if (recheck.kind === "full") say(`check:changed: full check, because ${recheck.reason}`);
  else {
    const pass = `the pass at ${recheck.proof.slice(0, 10)}`;
    say(
      scope === "none"
        ? `check:changed: nothing changed since ${pass}, so that pass stands`
        : `check:changed: since ${pass} a rebase brought in only others' changes; ${
            scope === "typecheck"
              ? "it changed none of this branch's files, so only the typecheck runs"
              : `it changed ${files.length} of this branch's file(s), so the full check runs, linting only those: ${files.join(", ")}`
          }`,
    );
  }
  const biomeIncludes = JSON.parse(readFileSync("biome.json", "utf8")).files.includes as string[];
  const quickNeeds = checkChangedNeeds(scope, lintedFiles(files, biomeIncludes).length);
  const headCommit = scope === "full" ? snapshotCommit(tree) : undefined;
  const nested = insideTests();
  const reachNeeds = headCommit && !nested ? reachedTestsNeeds(reachFileCount(base, headCommit)) : undefined;
  const needs =
    quickNeeds && reachNeeds
      ? {
          processors: Math.max(quickNeeds.processors, reachNeeds.processors),
          memoryMib: Math.max(quickNeeds.memoryMib, reachNeeds.memoryMib),
        }
      : quickNeeds;
  const place = needs ? await takeHeavyRunPlace("check-changed", { needs, rerun: thisRun() }) : { close() {} };
  const { main, note } = scope === "full" ? freshMain() : { main: "origin/main", note: undefined };
  if (note) say(`check:changed: ${note}`);
  const snapshot = scope === "full" ? snapshotCheckout(tree, process.cwd(), headCommit) : undefined;
  let snapshotKept = Boolean(snapshot);
  const dropSnapshot = () => {
    if (!snapshotKept) return;
    snapshotKept = false;
    snapshot?.remove();
  };
  try {
    if (scope !== "none") writeCompiledMessages();
    const steps: Step[] = [];
    if (scope === "typecheck") steps.push(TYPECHECK);
    if (scope === "full") {
      const biome = biomeStep(files);
      if (biome) steps.push(biome);
      if (renderer.length)
        steps.push({
          label: "adherence",
          command: "pnpm",
          args: [
            "exec",
            "eslint",
            "--config",
            "eslint.adherence.config.mjs",
            "--no-config-lookup",
            ...renderer,
          ],
        });
      for (const args of checkScripts(scripts.check ?? ""))
        steps.push({ label: args.join(" "), command: "node", args });
      // The pull request's own checks, started as CI's steps start them
      // (scripts/pr-checks.ts). Those that read commits or main's merge run
      // in a checkout of the working copy committed on top of HEAD.
      steps.push(...sharedSteps(SHARED_CHECKS, { main, base }, snapshot?.dir));
      // Called directly, not through `pnpm typecheck`, which CI mode refuses.
      steps.push(TYPECHECK);
    }
    const lanes = place.needs
      ? checkChangedLanes(place.needs)
      : place.hold
        ? checkChangedLanes(needs ?? HEAVY_RUN_NEEDS["check-changed"])
        : quickCheckLanes({ cores: jobCores(), memoryBytes: jobMemory() });
    // The raw-words lint reads the branch check's base from CHANGE_BASE, as that
    // check's own steps do.
    const childEnv = {
      ...process.env,
      CHANGE_BASE: base,
      ...(place.hold ? passHold(place.hold) : {}),
    };
    const results = await sideBySide(steps, lanes, (step) => run(step, childEnv));
    for (const { step, ok, output } of results) {
      process.stdout.write(output);
      if (!ok) console.error(`check:changed: ${step.label} failed`);
    }
    // The reached tests read only the snapshot's commit, so its files go before they start.
    dropSnapshot();
    let passed = results.every((result) => result.ok);
    if (scope === "full") {
      const reach = SHARED_CHECKS.filter((check) => check.heavy);
      if (nested)
        console.log("check:changed: the tests that read a changed file are not started again from inside them");
      else if (!passed)
        console.log("check:changed: the tests that read a changed file were not run, since a step above failed; they run once those pass");
      else
        for (const check of reach) {
          const [command = "node", ...args] = runCommand(check.id, { main, base, head: snapshot?.commit, maxWorkers: REACH_WORKERS });
          console.log(`check:changed: ${check.label}`);
          const ok = await runStreaming({ label: check.label, command, args }, { ...childEnv });
          if (!ok) console.error(`check:changed: ${check.label} failed`);
          passed &&= ok;
        }
      const hosted = [
        ...new Set([
          ...HOSTED_ONLY.filter((item) => item.checksCode).map((item) => item.workflow),
          ...CODE_CHECKS_STEPS.filter((item) => item.kind === "hosted").map((item) => `ci.yml's ${item.name ?? item.run}`),
        ]),
      ];
      console.log(`check:changed: these run only on hosted machines, so a pass here leaves them to the pull request's checks: ${hosted.join(", ")}`);
    }
    // Only a pass is kept, so a failure always leaves the last pass to compare with.
    if (passed)
      try {
        recordProof(base, tree);
      } catch (error) {
        console.log(
          `check:changed: passed, but could not keep this pass for a later re-check: ${String(error)}`,
        );
      }
    process.exitCode = passed ? 0 : 1;
  } finally {
    dropSnapshot();
    place.close();
  }
}
