/**
 * The one list of checks a pull request must pass, and the one way to run each.
 * CI's workflow steps start a check as `node scripts/pr-checks.ts run <id>`, and
 * `pnpm check:changed` starts the same commands before every push, so a push
 * fails locally on whatever CI would fail on. A check that cannot run on a
 * crewmate's computer is listed in `HOSTED_ONLY` with where it runs instead;
 * tests/pr-checks.test.ts holds every pull request workflow to being named
 * here, so a new check cannot reach CI without a decision about the local run.
 *
 *   node scripts/pr-checks.ts run <id> [--main <ref>] [--base <ref>] [--part <n[/count]>]
 *   node scripts/pr-checks.ts list
 */
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";

/** The refs a check reads: main's version, the commit the change started from, and the tests' part. */
export type ReadRef = "main" | "base" | "part";

export interface Context {
  main: string;
  base: string;
  part?: string;
  /** The workers the tests may start, when the local check holds them below the runner's own. */
  maxWorkers?: number;
  /**
   * The commit whose files the change is measured to, when it is not HEAD: the local check names its snapshot
   * of the working copy, so a file edited and not yet committed reaches its readers as a committed one does in CI.
   */
  head?: string;
}

export interface SharedCheck {
  id: string;
  label: string;
  /** The workflow file whose step runs it. */
  workflow: string;
  /** Which of `Context`'s refs it reads. */
  reads: readonly ReadRef[];
  /**
   * `snapshot` reads git history or the branch merged onto main, so locally it runs in a checkout of the
   * working copy's files committed on top of HEAD, which holds the edits no commit has yet;
   * `working-copy` reads the files where they are.
   */
  runsIn: "snapshot" | "working-copy";
  /** Starts vitest, so locally it waits for the computer's load line and runs after the quick checks. */
  heavy: boolean;
  command(context: Context): { program: string; args: string[] };
}

export const SHARED_CHECKS: readonly SharedCheck[] = [
  {
    id: "release-notes",
    label: "release notes (the branch merged onto main, read by main's rules)",
    workflow: "ci.yml",
    reads: ["main"],
    runsIn: "snapshot",
    heavy: false,
    command: ({ main }) => ({ program: "bash", args: ["scripts/release-notes-change.sh", main] }),
  },
  {
    id: "languages-on-main",
    label: "languages on main",
    workflow: "ci.yml",
    reads: ["main"],
    runsIn: "snapshot",
    heavy: false,
    command: ({ main }) => ({ program: "bash", args: ["scripts/languages-on-main.sh", main] }),
  },
  {
    id: "size-headroom",
    label: "size headroom",
    workflow: "ci.yml",
    reads: ["base"],
    runsIn: "working-copy",
    heavy: false,
    command: ({ base }) => ({ program: "node", args: ["scripts/file-sizes.ts", "--headroom", "--base", base] }),
  },
  {
    id: "phone-contract",
    label: "phone contract flag",
    workflow: "ci.yml",
    reads: ["base"],
    runsIn: "working-copy",
    heavy: false,
    command: ({ base }) => ({ program: "node", args: ["scripts/phone-contract-flag.ts", "--base", base] }),
  },
  {
    id: "surface-names",
    label: "surface-name ledger",
    workflow: "surface-names.yml",
    reads: [],
    runsIn: "working-copy",
    heavy: false,
    command: () => ({ program: "node", args: ["scripts/encephalon/surface-names.ts"] }),
  },
  {
    id: "reached-tests",
    label: "tests that read a changed file",
    workflow: "ci.yml",
    reads: ["base", "part"],
    runsIn: "working-copy",
    heavy: true,
    command: ({ base, part, head, maxWorkers }) => ({
      program: "node",
      args: [
        "scripts/unit-repeats.ts",
        "--reach",
        "--base",
        base,
        ...(head ? ["--head", head] : []),
        ...(part ? ["--part", part] : []),
        ...(maxWorkers ? ["--max-workers", String(maxWorkers)] : []),
        "--run",
      ],
    }),
  },
];

export interface HostedOnly {
  /** The workflow file. */
  workflow: string;
  /** What it checks, and why a crewmate's computer does not run it. */
  why: string;
  /** False for a workflow that checks no code: labels, statuses and reruns. */
  checksCode: boolean;
}

/**
 * Every other workflow a pull request starts, and why it is not in `SHARED_CHECKS`: it needs hosted machines
 * (Windows, a browser matrix, the built app on a display) or is bookkeeping that checks no code.
 */
export const HOSTED_ONLY: readonly HostedOnly[] = [
  { workflow: "ci.yml", why: "its build, critical-path and window-methods journeys, the browser tests and the typecheck's hosted copy: journeys run on a display, and the typecheck and lint already run in pnpm check:changed", checksCode: true },
  { workflow: "windows.yml", why: "Windows build and tests: they need a Windows machine", checksCode: true },
  { workflow: "wsl.yml", why: "the Windows Subsystem for Linux journeys: they need a Windows machine", checksCode: true },
  { workflow: "journeys.yml", why: "journeys a change requests: they start the built app on a display, and the project's rule forbids the full journey suite locally", checksCode: true },
  { workflow: "phone.yml", why: "iPhone and Android builds: they need a Mac and the phone toolchains", checksCode: true },
  { workflow: "docs-site.yml", why: "the docs site build and its page tests in a browser, only when a change touches the site", checksCode: true },
  { workflow: "share-page.yml", why: "the share page's browser tests in three browsers, only when a change touches the page", checksCode: true },
  { workflow: "upstream-gate.yml", why: "the upstream gate: it reads the release's wait and the sync's review labels, which exist only on the sync's pull request", checksCode: true },
  { workflow: "sync-regenerate.yml", why: "regenerates an upstream sync's generated files on its pull request; checks no code", checksCode: false },
  { workflow: "batch-pull-request.yml", why: "the swept batch's own run, which starts only on a batch pull request", checksCode: false },
  { workflow: "contributors.yml", why: "an outside contributor's pull request; this project takes none", checksCode: false },
  { workflow: "contributor-agreement.yml", why: "the contributor agreement status; checks no code", checksCode: false },
  { workflow: "contributor-stop.yml", why: "stops an outside contributor's failed run; checks no code", checksCode: false },
  { workflow: "check-file-flag.yml", why: "labels an outside pull request that edits check files; checks no code", checksCode: false },
  { workflow: "careful-review-check.yml", why: "the Careful review status on a pull request; it reads the description, not the code", checksCode: false },
  { workflow: "failed-checks.yml", why: "comments on an outside pull request's failed jobs; checks no code", checksCode: false },
  { workflow: "unplaced-jobs.yml", why: "reruns jobs GitHub never placed; checks no code", checksCode: false },
  { workflow: "alpha-wait.yml", why: "waits for an alpha cut on main's check; checks no code", checksCode: false },
  { workflow: "app-store-watch.yml", why: "watches App Store review on a schedule; checks no code", checksCode: false },
  { workflow: "verify.yml", why: "the full verification main and the alphas run, with Mac and Windows lanes; a pull request starts it only on request", checksCode: true },
];

export interface CodeChecksStep {
  /** The whole text of the step's `run`: a step that changes is no longer the one decided on. */
  run: string;
  /** What a line naming a hosted-only step calls it. */
  name?: string;
  /** `local` runs in `pnpm check:changed` too, as itself or as its own subset; `setup` checks nothing; `hosted` runs only in CI. */
  kind: "local" | "setup" | "hosted";
  why: string;
}

/**
 * Every `run` step of ci.yml's code-checks job that is not a shared check. tests/pr-checks.test.ts holds the job to
 * this list, so a step added or edited there is decided on, not left unrun before a push.
 */
export const CODE_CHECKS_STEPS: readonly CodeChecksStep[] = [
  {
    run: "# A self-hosted machine may keep an earlier job's files here.\nshopt -s dotglob\nrm -rf -- ./*\ngit init -q .\ngit remote add origin \"$GITHUB_SERVER_URL/$GITHUB_REPOSITORY\"\n# The token rides this fetch alone, never the saved config, so no\n# later step reads it from the checkout.\nauth=$(printf 'x-access-token:%s' \"$TOKEN\" | base64 | tr -d '\\n')\necho \"::add-mask::$auth\"\nexport GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0=\"http.$GITHUB_SERVER_URL/.extraheader\" GIT_CONFIG_VALUE_0=\"AUTHORIZATION: basic $auth\"\n# Three tries, as actions/checkout makes, for a fetch the network drops.\nfor try in 1 2 3; do\n  if git -c protocol.version=2 fetch --no-tags --no-recurse-submodules origin \"$GITHUB_SHA\" \\\n    '+refs/heads/main:refs/remotes/origin/main' \\\n    '+refs/heads/infinitary-batch/*:refs/remotes/origin/infinitary-batch/*' \\\n    '+refs/tags/v*:refs/tags/v*'; then\n    break\n  fi\n  [ \"$try\" = 3 ] && exit 1\n  sleep $((try * 10))\ndone\nunset GIT_CONFIG_COUNT GIT_CONFIG_KEY_0 GIT_CONFIG_VALUE_0\ngit checkout -q --force -B \"$GITHUB_REF_NAME\" \"$GITHUB_SHA\"\n",
    kind: "setup",
    why: "checks out the branch with main, the batches and the release tags",
  },
  {
    run: "pnpm install --frozen-lockfile",
    kind: "setup",
    why: "installs the packages",
  },
  {
    run: "node scripts/unit-repeats.ts --reach --base \"$CHANGE_BASE\" --later-parts",
    kind: "setup",
    why: "counts the parts of the tests a change reaches, which the reached-tests check runs",
  },
  {
    run: "pnpm typecheck",
    kind: "local",
    why: "check:changed runs the typecheck",
  },
  {
    run: "pnpm check",
    kind: "local",
    why: "check:changed runs the node scripts pnpm check runs and Biome on the changed files",
  },
  {
    run: "# A plain request checks the selected commit against its first parent.\nchanged=$(git diff --name-only --no-renames \"${CHANGE_BASE:-HEAD^1}\" HEAD -- \\\n  tailscale-helper/ scripts/generate-tailscale-licenses.ts \\\n  android/app/src/main/assets/licenses/tailscale-NOTICE.txt)\nif [ -n \"$changed\" ]; then\n  echo 'run=true' >> \"$GITHUB_OUTPUT\"\nfi\n",
    kind: "setup",
    why: "finds whether the Tailscale helper changed",
  },
  {
    run: "(cd tailscale-helper && GOTOOLCHAIN=auto go test -v -tags ts_omit_logtail -count=1 ./...) && node scripts/generate-tailscale-licenses.ts --check",
    kind: "hosted",
    why: "the Tailscale helper's Go tests and licence check, which run only when its files change; pnpm check:changed does not start them, so the pull request's check is the first to",
    name: "the Tailscale helper tests",
  },
  {
    run: "pnpm lint:adherence",
    kind: "local",
    why: "check:changed lints the changed renderer files",
  },
];

export function checkById(id: string): SharedCheck {
  const found = SHARED_CHECKS.find((check) => check.id === id);
  if (!found) throw new Error(`No pull request check is named ${id}; they are ${SHARED_CHECKS.map((check) => check.id).join(", ")}.`);
  return found;
}

/** The command line a check runs with these refs, as CI's step and the local check both start it. */
export function runCommand(id: string, context: Context): string[] {
  const { program, args } = checkById(id).command(context);
  return [program, ...args];
}

function flag(args: readonly string[], name: string): string | undefined {
  const at = args.indexOf(name);
  return at === -1 ? undefined : args[at + 1];
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [verb, id, ...rest] = process.argv.slice(2);
  if (verb === "list") {
    for (const check of SHARED_CHECKS) console.log(`${check.id}\t${check.workflow}\t${check.label}`);
    for (const other of HOSTED_ONLY) console.log(`hosted-only\t${other.workflow}\t${other.why}`);
  } else if (verb === "run" && id) {
    const check = checkById(id);
    const context = { main: flag(rest, "--main"), base: flag(rest, "--base"), part: flag(rest, "--part") };
    for (const name of check.reads)
      if (name !== "part" && !context[name]) {
        console.error(`${id} reads --${name}; pass it.`);
        process.exit(2);
      }
    const [program, ...args] = runCommand(id, context as Context);
    process.exitCode = spawnSync(program as string, args, { stdio: "inherit" }).status ?? 1;
  } else {
    console.error("usage: node scripts/pr-checks.ts run <id> [--main <ref>] [--base <ref>] [--part <n>] | list");
    process.exitCode = 2;
  }
}
