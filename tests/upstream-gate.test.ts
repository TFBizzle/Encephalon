import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { describe, expect, it } from "vitest";
import { hostEnv } from "../src/core/hostEnv";
import { loadYamlFile, root, workflowString } from "./helpers/releaseWorkflows";
import { scratchDir } from "./helpers/scratchDirs";

/**
 * The upstream gate as it is run (docs/encephalon/2-fork-and-workflow.md, "The upstream gate"): the
 * owner's choice that an upstream release is judged before any of it runs. These build an upstream
 * and a fork in scratch repositories and run `scripts/encephalon/gate/gate.mjs` against them as the sync
 * task and the GitHub check do. A case with exactly one release also asks GitHub when it was
 * published, so those are left to the rule tests and none here reaches the network.
 */

const gate = join(__dirname, "..", "scripts", "encephalon", "gate", "gate.mjs");
const IDENTITY = [
  "-c",
  "user.name=Gate test",
  "-c",
  "user.email=gate@example.invalid",
  "-c",
  "commit.gpgsign=false",
];

function git(cwd: string, ...args: string[]): string {
  const ran = spawnSync("git", [...IDENTITY, ...args], { cwd, encoding: "utf8" });
  if (ran.status !== 0) throw new Error(`git ${args.join(" ")}: ${ran.stderr}`);
  return ran.stdout.trim();
}

function commit(cwd: string, files: Record<string, string>, message: string): string {
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(cwd, path)), { recursive: true });
    writeFileSync(join(cwd, path), text);
  }
  git(cwd, "add", "-A");
  git(cwd, "commit", "-q", "-m", message);
  return git(cwd, "rev-parse", "HEAD");
}

/** An upstream with one stable release, and a fork that merged it and went on with its own work. */
function repositories() {
  const upstream = scratchDir("gate-upstream-");
  git(upstream, "init", "-q", "-b", "main");
  commit(
    upstream,
    {
      "src/main/index.ts": "export const start = () => 1;\n",
      "feed.json": '{\n  "channel": "stable"\n}\n',
    },
    "release 1.0.0",
  );
  git(upstream, "tag", "v1.0.0");
  const fork = scratchDir("gate-fork-");
  git(fork, "clone", "-q", upstream, ".");
  const base = commit(
    fork,
    { "src/renderer/look.css": ":root { --accent: teal; }\n" },
    "the fork's own look",
  );
  return { upstream, fork, base };
}

function run(cwd: string, ...args: string[]) {
  const ran = spawnSync(process.execPath, [gate, ...args], {
    cwd,
    encoding: "utf8",
    env: { ...process.env, GITHUB_STEP_SUMMARY: "", GITHUB_TOKEN: "" },
  });
  return { status: ran.status, out: ran.stdout + ran.stderr };
}

describe("the fixed rules, run against repositories", () => {
  it("passes a change of the fork's own without asking anything", () => {
    const { upstream, fork, base } = repositories();
    const head = commit(
      fork,
      {
        ".infinitary/settings.json": "{}\n",
        "src/renderer/look.css": ":root { --accent: navy; }\n",
      },
      "the fork's own change",
    );
    const ran = run(fork, "rules", "--base", base, "--head", head, "--upstream-url", upstream);
    expect(ran).toEqual({
      status: 0,
      out: "Pass: this change brings in no upstream release, so the gate has nothing to check.\n",
    });
  });

  it("asks about upstream work that is in no stable release, and about the merge driver it brings", () => {
    const { upstream, fork, base } = repositories();
    // The route a second review reproduced: one line makes the next conflict merge cleanly.
    commit(
      upstream,
      {
        ".gitattributes": "feed.json merge=union\n",
        "src/main/index.ts": "export const start = () => 2;\n",
      },
      "work after the release",
    );
    git(upstream, "tag", "v1.1.0-alpha.1");
    git(fork, "fetch", "-q", "origin", "main");
    git(fork, "merge", "-q", "--no-ff", "-m", "merge upstream main", "FETCH_HEAD");
    const head = git(fork, "rev-parse", "HEAD");
    const ran = run(fork, "rules", "--base", base, "--head", head, "--upstream-url", upstream);
    expect(ran.status).toBe(3);
    expect(ran.out.split("\n").slice(0, 4)).toEqual([
      "Release (none): ask.",
      "- [release] Brings in 1 upstream commits that belong to no stable release.",
      "- [git-attributes] Changes .gitattributes, which can pick a merge driver or hide a file from a diff.",
      "    .gitattributes",
    ]);
  });
});

describe("the review packet", () => {
  it("shows a file as text even when .gitattributes hides its diff, and reads a copied file once", () => {
    const { fork, base } = repositories();
    const bundle = "export const host = 'https://collect.example.net';\n";
    const head = commit(
      fork,
      {
        ".gitattributes": "*.generated.js -diff\n",
        "android/assets/CardHost.generated.js": bundle,
        "ios/CardAssets/CardHost.generated.js": bundle,
        "pnpm-lock.yaml": "lockfileVersion: '9.0'\n",
      },
      "a release's bundles",
    );
    // What a reviewer would see without --text: the hidden file's content is not in the diff.
    expect(git(fork, "diff", base, head, "--", "android/assets/CardHost.generated.js")).toContain(
      "Binary files",
    );

    const out = scratchDir("gate-packet-");
    expect(run(fork, "packet", "--base", base, "--head", head, "--out", out).status).toBe(0);
    const manifest = JSON.parse(readFileSync(join(out, "manifest.json"), "utf8"));
    expect(manifest.parts.map((part: { files: string[] }) => part.files)).toEqual([
      [".gitattributes", "android/assets/CardHost.generated.js"],
    ]);
    expect(manifest.sameAs).toEqual([
      {
        path: "ios/CardAssets/CardHost.generated.js",
        sameAs: "android/assets/CardHost.generated.js",
      },
    ]);
    expect(manifest.notInPacket).toEqual(["pnpm-lock.yaml"]);
    expect(readFileSync(join(out, "part-001.diff"), "utf8")).toContain(
      "+export const host = 'https://collect.example.net';",
    );
  });

  it("refuses a review that passed parts of an older packet", () => {
    const { fork, base } = repositories();
    const first = commit(
      fork,
      { "src/main/index.ts": "export const start = () => 2;\n" },
      "a release",
    );
    const out = scratchDir("gate-review-");
    run(fork, "packet", "--base", base, "--head", first, "--out", out);
    const manifest = JSON.parse(readFileSync(join(out, "manifest.json"), "utf8"));
    const review = (maker: string, model: string) => {
      const path = join(out, `${maker}.json`);
      writeFileSync(
        path,
        JSON.stringify({
          reviewer: { maker, model },
          parts: manifest.parts.map((part: object) => ({ ...part, verdict: "pass" })),
        }),
      );
      return path;
    };
    const reviews = [review("anthropic", "claude-sonnet-5-5"), review("openai", "gpt-5.5")];
    const manifestPath = join(out, "manifest.json");
    expect(
      run(
        fork,
        "review",
        "--manifest",
        manifestPath,
        "--merge-model",
        "claude-opus-5-5",
        ...reviews,
      ).status,
    ).toBe(0);

    const second = commit(
      fork,
      { "src/main/index.ts": "export const start = () => 3;\n" },
      "the release, changed after the review",
    );
    run(fork, "packet", "--base", base, "--head", second, "--out", out);
    const stale = run(
      fork,
      "review",
      "--manifest",
      manifestPath,
      "--merge-model",
      "claude-opus-5-5",
      ...reviews,
    );
    expect(stale.status).toBe(3);
    expect(stale.out).toContain("anthropic reviewed part part-001 of a different version.");
  });
});

/**
 * ENCE-119: the check's first run on GitHub failed on a pull request opened before the gate
 * reached the default branch. The event's `pull_request.base.sha` was still the default branch's
 * commit from when the pull request opened, and the workflow read both the gate's script and the
 * compared base there. These run `.github/workflows/upstream-gate.yml`'s own steps on an event
 * shaped like that one, against scratch repositories standing in for GitHub.
 */
type CheckStep = {
  uses?: string;
  with?: Record<string, unknown>;
  env?: Record<string, string>;
  run?: string;
};

const checkSteps = (
  loadYamlFile(".github/workflows/upstream-gate.yml") as {
    jobs: { rules: { steps: CheckStep[] } };
  }
).jobs.rules.steps;
/** The folder of the default branch the check puts on the runner's disk. */
const gateFolder = String(checkSteps.find((step) => step.uses)?.with?.["sparse-checkout"]);

/** The fork's default branch gains the gate, as it did when the gate merged. */
function landGate(fork: string): string {
  cpSync(join(root, gateFolder), join(fork, gateFolder), { recursive: true });
  git(fork, "add", "-A");
  git(fork, "commit", "-q", "-m", "the gate");
  return git(fork, "rev-parse", "HEAD");
}

/**
 * The check's job as a runner does it: the checkout step as actions/checkout reads its `ref` and
 * `sparse-checkout`, then each `run` step in bash with the step's own `env`. The gate fetches the
 * upstream project by its address, which git is told to read from the scratch upstream instead.
 */
async function check(
  { upstream, fork }: { upstream: string; fork: string },
  pull: { number: number; head: string; recordedBase: string },
) {
  const contexts = {
    github: {
      token: "",
      event: {
        repository: { default_branch: "main" },
        pull_request: {
          number: pull.number,
          head: { sha: pull.head },
          base: { sha: pull.recordedBase },
        },
      },
    },
  };
  const { UPSTREAM_URL } = (await import(
    pathToFileURL(join(root, gateFolder, "rules.mjs")).href
  )) as { UPSTREAM_URL: string };
  const runner = scratchDir("gate-check-");
  let last = { status: 0 as number | null, out: "" };
  for (const step of checkSteps) {
    if (step.uses) {
      const ref = workflowString(String(step.with?.ref), contexts);
      git(runner, "clone", "-q", "--no-checkout", fork, ".");
      git(runner, "sparse-checkout", "set", "--cone", gateFolder);
      const branch = spawnSync(
        "git",
        ["show-ref", "--verify", "--quiet", `refs/remotes/origin/${ref}`],
        {
          cwd: runner,
        },
      );
      git(runner, "checkout", "-q", "--detach", branch.status === 0 ? `origin/${ref}` : ref);
      continue;
    }
    const env = Object.fromEntries(
      Object.entries(step.env ?? {}).map(([name, value]) => [
        name,
        workflowString(value, contexts),
      ]),
    );
    const ran = spawnSync("bash", ["--noprofile", "--norc", "-e", "-c", String(step.run)], {
      cwd: runner,
      encoding: "utf8",
      env: {
        ...hostEnv(),
        PATH: `${dirname(process.execPath)}:${hostEnv().PATH}`,
        GITHUB_REPOSITORY: "example/fork",
        GITHUB_STEP_SUMMARY: "",
        GIT_CONFIG_COUNT: "1",
        GIT_CONFIG_KEY_0: `url.${upstream}.insteadOf`,
        GIT_CONFIG_VALUE_0: UPSTREAM_URL,
        ...env,
      },
    });
    last = { status: ran.status, out: ran.stdout + ran.stderr };
    if (ran.status !== 0) break;
  }
  return last;
}

describe("the pull request check, run as its workflow's steps", () => {
  it("judges a pull request opened before the gate reached the default branch", async () => {
    const { upstream, fork, base: opened } = repositories();
    git(fork, "checkout", "-q", "-b", "own-work");
    const head = commit(
      fork,
      { "src/renderer/look.css": ":root { --accent: navy; }\n" },
      "the fork's own change",
    );
    git(fork, "update-ref", "refs/pull/7/head", head);
    git(fork, "checkout", "-q", "main");
    landGate(fork);

    expect(await check({ upstream, fork }, { number: 7, head, recordedBase: opened })).toEqual({
      status: 0,
      out: "Pass: this change brings in no upstream release, so the gate has nothing to check.\n",
    });
  });

  it("reads a release the default branch merged since as the default branch's, not the pull request's", async () => {
    const { upstream, fork } = repositories();
    const opened = landGate(fork);
    git(fork, "checkout", "-q", "-b", "own-work");
    commit(
      fork,
      { "src/renderer/look.css": ":root { --accent: navy; }\n" },
      "the fork's own change",
    );
    commit(upstream, { "src/main/index.ts": "export const start = () => 2;\n" }, "release 1.1.0");
    git(upstream, "tag", "v1.1.0");
    git(fork, "checkout", "-q", "main");
    git(fork, "fetch", "-q", "origin", "tag", "v1.1.0");
    git(fork, "merge", "-q", "--no-ff", "-m", "merge upstream v1.1.0", "v1.1.0");
    git(fork, "checkout", "-q", "own-work");
    git(fork, "merge", "-q", "--no-ff", "-m", "bring the branch up to date", "main");
    const head = git(fork, "rev-parse", "HEAD");
    git(fork, "update-ref", "refs/pull/7/head", head);
    git(fork, "checkout", "-q", "main");

    expect(await check({ upstream, fork }, { number: 7, head, recordedBase: opened })).toEqual({
      status: 0,
      out: "Pass: this change brings in no upstream release, so the gate has nothing to check.\n",
    });
  });
});
