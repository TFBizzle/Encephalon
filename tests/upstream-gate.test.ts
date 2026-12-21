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
 * Whether a sync merges on its own (docs/encephalon/2-fork-and-workflow.md, "Whether a sync merges on its own"):
 * the owner's standing choice that the daily sync merges by itself only when the gate's wait,
 * fixed rules, two-maker review and tests all pass, and otherwise asks first. Its sync rule holds
 * the merge card for the owner's click whenever `gate.mjs land` does not pass. Each case merges
 * a scratch upstream's release into a fork as the sync does and runs the gate's own rules, packet
 * and land on it. The release is answered as published, and the rules are run four days later.
 */
describe("the landing check, run against a sync", () => {
  const published = join(scratchDir("gate-published-"), "published.mjs");
  writeFileSync(
    published,
    [
      "globalThis.fetch = async (url) =>",
      "  String(url).includes('/releases/tags/')",
      "    ? Response.json({ draft: false, prerelease: false, published_at: new Date().toISOString() })",
      "    : new Response(null, { status: 404 });",
      "",
    ].join("\n"),
  );
  const later = new Date(Date.now() + 4 * 24 * 60 * 60 * 1000).toISOString();
  const gateRun = (cwd: string, ...args: string[]) => {
    const ran = spawnSync(process.execPath, [gate, ...args], {
      cwd,
      encoding: "utf8",
      env: {
        ...hostEnv(),
        GITHUB_STEP_SUMMARY: "",
        GITHUB_TOKEN: "",
        NODE_OPTIONS: `--import=${pathToFileURL(published).href}`,
      },
    });
    return { status: ran.status, out: ran.stdout + ran.stderr };
  };

  /** A release 1.1.0 upstream, merged on the fork's sync branch; with `clash`, both sides changed one line. */
  function sync({ clash = false, upstreamMerge = false } = {}) {
    const { upstream, fork } = repositories();
    if (upstreamMerge) {
      // Upstream's own merge, its conflict resolved by upstream before the release.
      git(upstream, "checkout", "-q", "-b", "side");
      commit(upstream, { "feed.json": '{\n  "channel": "beta"\n}\n' }, "upstream's side work");
      git(upstream, "checkout", "-q", "main");
      commit(upstream, { "feed.json": '{\n  "channel": "edge"\n}\n' }, "upstream's main work");
      expect(spawnSync("git", [...IDENTITY, "merge", "-q", "side"], { cwd: upstream }).status).toBe(
        1,
      );
      commit(upstream, { "feed.json": '{\n  "channel": "stable"\n}\n' }, "merge side");
    }
    commit(upstream, { "src/main/index.ts": "export const start = () => 2;\n" }, "release 1.1.0");
    git(upstream, "tag", "v1.1.0");
    if (clash)
      commit(
        fork,
        { "src/main/index.ts": "export const start = () => 10;\n" },
        "the fork's own start",
      );
    const base = git(fork, "rev-parse", "HEAD");
    git(fork, "fetch", "-q", "--tags", "origin");
    git(fork, "checkout", "-q", "-b", "sync");
    const merged = spawnSync(
      "git",
      [...IDENTITY, "merge", "-q", "--no-ff", "-m", "chore(sync): merge upstream v1.1.0", "v1.1.0"],
      { cwd: fork, encoding: "utf8" },
    );
    if (merged.status !== 0) {
      writeFileSync(join(fork, "src/main/index.ts"), "export const start = () => 2 + 10;\n");
      git(fork, "add", "src/main/index.ts");
      git(fork, "commit", "-q", "--no-edit");
    }
    return { upstream, fork, base, head: git(fork, "rev-parse", "HEAD") };
  }

  /** The gate's rules, packet and land on one commit, as the sync rule's "Land it" runs them. */
  function land(
    { upstream, fork, base, head }: ReturnType<typeof sync>,
    { makers = ["Anthropic", "OpenAI"], rulesAt = head } = {},
  ) {
    const out = scratchDir("gate-land-");
    const rules = join(out, "rules.json");
    const from = ["--upstream-url", upstream];
    gateRun(
      fork,
      "rules",
      "--base",
      base,
      "--head",
      rulesAt,
      "--now",
      later,
      "--json",
      rules,
      ...from,
    );
    gateRun(fork, "packet", "--base", base, "--head", head, "--out", out);
    const manifest = JSON.parse(readFileSync(join(out, "manifest.json"), "utf8"));
    const models: Record<string, string> = { Anthropic: "claude-sonnet-5-5", OpenAI: "gpt-5.5" };
    const reviews = makers.map((maker) => {
      const path = join(out, `${maker}.json`);
      writeFileSync(
        path,
        JSON.stringify({
          reviewer: { maker, model: models[maker] },
          parts: manifest.parts.map((part: object) => ({ ...part, verdict: "pass" })),
        }),
      );
      return path;
    });
    const asked = [
      "land",
      "--head",
      head,
      "--main",
      "main",
      "--rules",
      rules,
      "--manifest",
      join(out, "manifest.json"),
      "--merge-model",
      "claude-opus-5-5",
      ...from,
      ...reviews,
    ];
    return gateRun(fork, ...asked);
  }
  const lastLine = (out: string) => out.trimEnd().split("\n").at(-1);

  it("lets a clean sync through only when the rules passed and two makers passed every part", () => {
    const merged = sync();
    const ran = land(merged);
    expect(ran).toEqual({
      status: 0,
      out: `Merges on its own: ${merged.head.slice(0, 12)} brings in v1.1.0 with no conflict, the fixed rules passed without the owner's label, and two makers passed every part of its review.\n`,
    });
  });

  it("holds a sync whose merge needed a hand, naming the file", () => {
    const merged = sync({ clash: true });
    const ran = land(merged);
    expect(ran.status).toBe(3);
    expect(ran.out).toContain(
      `- [conflict] Merge ${merged.head.slice(0, 12)} (chore(sync): merge upstream v1.1.0) had conflicts in 1 file, resolved by hand on this branch.\n    src/main/index.ts\n`,
    );
    expect(lastLine(ran.out)).toBe(
      "asks first: The upstream gate leaves this merge to the owner's click: the sync resolved conflicts in 1 file.",
    );
  });

  it("holds a sync that one maker reviewed", () => {
    const ran = land(sync(), { makers: ["Anthropic"] });
    expect(ran.status).toBe(3);
    expect(ran.out).toContain("- [review] The review needs two makers and has 1.\n");
    expect(lastLine(ran.out)).toBe(
      "asks first: The upstream gate leaves this merge to the owner's click: the review is not a two-maker pass of this version.",
    );
  });

  it("holds a sync whose fixed rules were read at an earlier commit", () => {
    const merged = sync();
    commit(merged.fork, { "docs/sync.md": "Merged upstream 1.1.0.\n" }, "a note after the merge");
    const head = git(merged.fork, "rev-parse", "HEAD");
    const ran = land({ ...merged, head }, { rulesAt: merged.head });
    expect(ran.status).toBe(3);
    expect(ran.out).toContain("- [version] The fixed rules were not run on this version.\n");
  });

  it("does not count a merge upstream made inside its own release", () => {
    const merged = sync({ upstreamMerge: true });
    expect(land(merged).status).toBe(0);
  });
});

/**
 * ENCE-119: the check's first run on GitHub failed on a pull request opened before the gate
 * reached the default branch. The event's `pull_request.base.sha` was still the default branch's
 * commit from when the pull request opened, and the workflow read both the gate's script and the
 * compared base there. Its clone also left file contents out, so on a release the gate fetched
 * each changed file on its own for nearly all of the job's time limit. These run
 * `.github/workflows/upstream-gate.yml`'s own steps on events shaped like those, against scratch
 * repositories standing in for GitHub.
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
/** The gate's folder on the default branch, as the check's last step names its script. */
const gateFolder = dirname(/node (\S+\/gate\.mjs)/.exec(String(checkSteps.at(-1)?.run))?.[1] ?? "");
const NOTHING_TO_CHECK =
  "Pass: this change brings in no upstream release, so the gate has nothing to check.\n";

/** The fork's default branch gains the gate, as it did when the gate merged. */
function landGate(fork: string): string {
  cpSync(join(root, gateFolder), join(fork, gateFolder), { recursive: true });
  git(fork, "add", "-A");
  git(fork, "commit", "-q", "-m", "the gate");
  return git(fork, "rev-parse", "HEAD");
}

/**
 * The check's job as a runner does it: the checkout step as actions/checkout reads its `ref`,
 * `filter` and `sparse-checkout`, then each `run` step in bash with the step's own `env`. The gate
 * fetches the upstream project by its address, which git is told to read from the scratch upstream
 * instead, and GitHub answers every question the gate asks it as it does for a release or a pull
 * request it does not have.
 */
async function check(
  {
    upstream,
    fork,
    defaultBranch = "main",
  }: { upstream: string; fork: string; defaultBranch?: string },
  pull: { number: number; head: string; recordedBase: string },
) {
  const contexts = {
    github: {
      token: "",
      event: {
        repository: { default_branch: defaultBranch },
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
  const notFound = join(scratchDir("gate-github-"), "not-found.mjs");
  writeFileSync(notFound, "globalThis.fetch = async () => new Response(null, { status: 404 });\n");
  let last = { status: 0 as number | null, out: "", runner };
  for (const step of checkSteps) {
    if (step.uses) {
      const ref = workflowString(String(step.with?.ref), contexts);
      const sparse = String(step.with?.["sparse-checkout"] ?? "")
        .split("\n")
        .filter(Boolean);
      // actions/checkout clones without file contents (`blob:none`) when it is given a sparse
      // checkout and no `filter` of its own, and GitHub serves a clone any filter it asks for.
      const filter = step.with?.filter ?? (sparse.length ? "blob:none" : null);
      git(fork, "config", "uploadpack.allowFilter", "true");
      git(
        runner,
        "clone",
        "-q",
        "--no-checkout",
        ...(filter ? [`--filter=${filter}`] : []),
        pathToFileURL(fork).href,
        ".",
      );
      if (sparse.length) git(runner, "sparse-checkout", "set", "--cone", ...sparse);
      const branch = spawnSync(
        "git",
        ["show-ref", "--verify", "--quiet", `refs/remotes/origin/${ref}`],
        { cwd: runner },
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
        NODE_OPTIONS: `--import=${pathToFileURL(notFound).href}`,
        GITHUB_REPOSITORY: "example/fork",
        GITHUB_STEP_SUMMARY: "",
        GIT_CONFIG_COUNT: "1",
        GIT_CONFIG_KEY_0: `url.${upstream}.insteadOf`,
        GIT_CONFIG_VALUE_0: UPSTREAM_URL,
        ...env,
      },
    });
    last = { status: ran.status, out: ran.stdout + ran.stderr, runner };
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

    const { status, out } = await check(
      { upstream, fork },
      { number: 7, head, recordedBase: opened },
    );
    expect({ status, out }).toEqual({ status: 0, out: NOTHING_TO_CHECK });
  });

  it("puts every file's contents of both sides on the runner, so the gate fetches none on its own", async () => {
    const { upstream, fork } = repositories();
    const opened = landGate(fork);
    git(fork, "checkout", "-q", "-b", "own-work");
    const head = commit(
      fork,
      { "src/renderer/look.css": ":root { --accent: navy; }\n" },
      "the fork's own change",
    );
    git(fork, "update-ref", "refs/pull/7/head", head);
    git(fork, "checkout", "-q", "main");

    const { status, runner } = await check(
      { upstream, fork },
      { number: 7, head, recordedBase: opened },
    );
    expect(status).toBe(0);
    // `--missing=print` lists each object the clone lacks behind a question mark.
    const lacking = git(
      runner,
      "rev-list",
      "--objects",
      "--missing=print",
      "HEAD",
      "refs/gate/pull-head",
    )
      .split("\n")
      .filter((line) => line.startsWith("?"));
    expect(lacking).toEqual([]);
  });

  /**
   * The rule, from the workflow page's "The upstream gate": a pull request that brings in an
   * upstream release never passes as one that brings in none. Every case here up to this bound:
   * the default branch has moved on by nothing, by a commit of its own, or by that and a merge of
   * release 1.1.0; the pull request has merged each of those points it could have; and it holds
   * upstream up to 1.0.0, 1.1.0, 1.2.0 or a commit past every release.
   */
  it("passes a pull request as bringing in no release only when the default branch commit it holds has all the upstream it holds", {
    timeout: 35_000,
  }, async () => {
    const { upstream, fork } = repositories();
    const opened = landGate(fork);
    const upstreamPoints = ["v1.0.0", "v1.1.0", "v1.2.0", "origin/main"];
    for (const [index, tag] of ["v1.1.0", "v1.2.0", null].entries()) {
      commit(
        upstream,
        { "src/main/index.ts": `export const start = () => ${index + 2};\n` },
        "upstream work",
      );
      if (tag) git(upstream, "tag", tag);
    }
    git(fork, "fetch", "-q", "--tags", "origin", "main");
    git(fork, "update-ref", "refs/remotes/origin/main", "FETCH_HEAD");

    // The default branch as it stood at each point, kept under a name of its own.
    git(fork, "branch", "default-0", opened);
    git(fork, "checkout", "-q", "-b", "default-1", opened);
    commit(fork, { "docs/own.md": "The fork's own page.\n" }, "the default branch's own change");
    git(fork, "checkout", "-q", "-b", "default-2");
    git(fork, "merge", "-q", "--no-ff", "-m", "merge upstream v1.1.0", "v1.1.0");

    const cases: { moved: number; merged: number; holds: number; point: string; head: string }[] =
      [];
    for (let merged = 0; merged <= 2; merged++) {
      for (const [holds, point] of upstreamPoints.entries()) {
        git(fork, "checkout", "-q", "-b", `pull-${merged}-${holds}`, opened);
        commit(
          fork,
          { "src/renderer/look.css": ":root { --accent: navy; }\n" },
          "the fork's own change",
        );
        if (merged)
          git(
            fork,
            "merge",
            "-q",
            "--no-ff",
            "-m",
            "bring the branch up to date",
            `default-${merged}`,
          );
        if (holds) git(fork, "merge", "-q", "--no-ff", "-m", "merge upstream", point);
        const head = git(fork, "rev-parse", "HEAD");
        for (let moved = merged; moved <= 2; moved++)
          cases.push({ moved, merged, holds, point, head });
      }
    }
    expect(cases).toHaveLength(24);

    for (const [index, { moved, merged, holds, point, head }] of cases.entries()) {
      const number = index + 1;
      git(fork, "update-ref", `refs/pull/${number}/head`, head);
      const ran = await check(
        { upstream, fork, defaultBranch: `default-${moved}` },
        { number, head, recordedBase: opened },
      );
      // Of the default branch's points only the last holds any upstream past 1.0.0: release 1.1.0.
      const [alreadyThere, firstBroughtIn] = merged === 2 ? [1, "v1.2.0"] : [0, "v1.1.0"];
      const expected =
        holds <= alreadyThere
          ? { status: 0, firstLine: NOTHING_TO_CHECK.trimEnd() }
          : { status: 3, firstLine: `Release ${firstBroughtIn}: ask.` };
      expect(
        { status: ran.status, firstLine: ran.out.split("\n")[0] },
        `default branch moved ${moved}, pull request merged ${merged} and holds upstream to ${point}`,
      ).toEqual(expected);
    }
  });
});
