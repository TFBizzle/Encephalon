import { describe, expect, it } from "vitest";
import type { Finding, Review } from "../scripts/encephalon/gate/rules.d.mts";
import {
  addedLineFindings,
  approvalLabel,
  binaryFindings,
  decide,
  installScriptFindings,
  landVerdict,
  lockFindings,
  pathFindings,
  reviewVerdict,
  waitFinding,
  workflowFindings,
} from "../scripts/encephalon/gate/rules.mjs";

/**
 * The upstream gate's fixed rules (docs/encephalon/2-fork-and-workflow.md, "The upstream gate"): the
 * owner chose that an upstream release merges on its own only when it waited three days and trips
 * none of these rules, and otherwise asks. Each case below is one rule from that choice, fed the
 * text upstream's own files take.
 */

const rulesOf = (findings: Finding[]) => findings.map((finding) => finding.rule);
const file = (path: string, status = "M", mode = "100644") => ({
  path,
  status,
  mode,
  blob: "0".repeat(40),
});

const DAY = 24 * 60 * 60 * 1000;
const NOW = Date.parse("2026-12-17T10:00:00Z");

describe("rules a path decides", () => {
  it("lets ordinary app code through", () => {
    expect(
      pathFindings({
        landing: [file("src/core/orchestrator/taskMoves.ts"), file("docs/forge.md")],
      }),
    ).toEqual([]);
  });

  it("asks when a release changes what the app trusts, including its launch and native key files", () => {
    const found = pathFindings({
      landing: [
        file("src/main/compileCache.ts"),
        file("scripts/mac-app-launcher.m"),
        file("src/main/host/nativeSecrets.ts"),
        file("packaging/release-identity.json"),
        file("electron-builder.linux.yml"),
      ],
    });
    expect(found).toEqual([
      {
        rule: "trust-and-signing",
        detail: "Changes what the app trusts or how it is signed.",
        files: [
          "electron-builder.linux.yml",
          "packaging/release-identity.json",
          "scripts/mac-app-launcher.m",
          "src/main/compileCache.ts",
          "src/main/host/nativeSecrets.ts",
        ],
      },
    ]);
  });

  it("asks on a .gitattributes at any depth", () => {
    expect(rulesOf(pathFindings({ landing: [file("android/.gitattributes", "A")] }))).toEqual([
      "git-attributes",
    ]);
  });

  it("asks when upstream edited the project's settings even though the merge kept the fork's copy", () => {
    const found = pathFindings({
      landing: [file("src/main/index.ts")],
      upstream: [file(".infinitary/settings.json")],
    });
    expect(found.map(({ rule, files }) => ({ rule, files }))).toEqual([
      { rule: "gate-and-settings", files: [".infinitary/settings.json"] },
    ]);
  });

  // Source: the gate's rule that a change to the gate itself asks (docs/encephalon/2-fork-and-workflow.md, "The upstream gate").
  it("asks under the gate's own rule when a release changes the gate's scripts", () => {
    const found = pathFindings({ landing: [file("scripts/encephalon/gate/rules.mjs")] });
    expect(found.map(({ rule, files }) => ({ rule, files }))).toContainEqual({
      rule: "gate-and-settings",
      files: ["scripts/encephalon/gate/rules.mjs"],
    });
  });

  it("asks when the Go modules the Mac build fetches change", () => {
    const found = pathFindings({
      landing: [file("tailscale-helper/go.mod"), file("tailscale-helper/go.sum")],
    });
    expect(found.map(({ rule, files }) => ({ rule, files }))).toEqual([
      { rule: "package-source", files: ["tailscale-helper/go.mod", "tailscale-helper/go.sum"] },
    ]);
  });

  it("asks on a new submodule and a new symbolic link", () => {
    const found = pathFindings({
      landing: [file("vendor/tool", "A", "160000"), file("scripts/run", "A", "120000")],
    });
    expect(rulesOf(found)).toEqual(["package-source", "hidden-code"]);
  });
});

describe("install scripts", () => {
  const POSTINSTALL =
    "node scripts/check-installed-packages.ts && node scripts/generate-messages.ts --compiled";
  const manifest = (postinstall: string) =>
    JSON.stringify({ name: "infinitary", scripts: { postinstall, test: "vitest run" } });
  const ALLOW =
    "allowBuilds:\n  electron: true\n  # a vetted set\n  sharp: false\nminimumReleaseAge: 0\n";

  it("passes a manifest whose install scripts and their files did not change", () => {
    const found = installScriptFindings({
      manifests: [
        {
          path: "package.json",
          base: manifest(POSTINSTALL),
          head: manifest(POSTINSTALL).replace("vitest run", "vitest run --silent"),
        },
      ],
      changedPaths: ["package.json", "src/main/index.ts"],
      workspace: { base: ALLOW, head: ALLOW },
    });
    expect(found).toEqual([]);
  });

  it("asks when the postinstall gains a step, and names the script", () => {
    const next = POSTINSTALL.replace(
      "&& node scripts/generate",
      "&& node scripts/apply-skipped-patches.ts && node scripts/generate",
    );
    const found = installScriptFindings({
      manifests: [{ path: "package.json", base: manifest(POSTINSTALL), head: manifest(next) }],
      changedPaths: ["package.json", "scripts/apply-skipped-patches.ts"],
      workspace: { base: ALLOW, head: ALLOW },
    });
    expect(found).toEqual([
      {
        rule: "install-script",
        detail: `package.json changes its postinstall script: ${next}`,
        files: ["package.json"],
      },
      {
        rule: "install-script",
        detail: "Changes a file the install scripts run.",
        files: ["scripts/apply-skipped-patches.ts"],
      },
    ]);
  });

  it("asks when a package is newly allowed to run its install script", () => {
    const found = installScriptFindings({
      manifests: [],
      changedPaths: ["pnpm-workspace.yaml"],
      workspace: { base: ALLOW, head: ALLOW.replace("sharp: false", "sharp: true") },
    });
    expect(found.map(({ rule, files }) => ({ rule, files }))).toEqual([
      { rule: "install-script", files: ["pnpm-workspace.yaml"] },
    ]);
  });
});

describe("new package versions", () => {
  const HASH =
    "sha512-Zx0EkEjYLFYs9b0S1T1cXSuV4tJ+Wr4ZrR1ySDeUG3RT2SGRmWHZgEo2dOZ3Ub0Hk9fWm3b7ZKyT5OQFt9wS4A==";
  const lock = (entries: string) =>
    `lockfileVersion: '9.0'\n\npackages:\n\n  minimatch@11.0.10:\n    resolution: {integrity: ${HASH}}\n    engines: {node: 20 || >=22}\n\n${entries}\nsnapshots:\n\n  minimatch@11.0.10: {}\n`;
  const entry = (key: string, resolution: string) => `  ${key}:\n    resolution: ${resolution}\n\n`;
  const registry =
    (published: string, integrity = HASH) =>
    async (name: string) => ({
      name,
      time: { "9.0.5": published },
      versions: { "9.0.5": { dist: { integrity } } },
    });
  const none = async (packages: unknown[]) => packages.map((): string[] => []);
  const run = (
    head: string,
    registryAnswer = registry("2026-11-01T00:00:00Z"),
    advisories = none,
  ) => lockFindings({ base: lock(""), head, registry: registryAnswer, advisories, now: NOW });

  it("passes a version the registry published long ago under the same hash", async () => {
    expect(await run(lock(entry("'@electron/asar@9.0.5'", `{integrity: ${HASH}}`)))).toEqual([]);
  });

  it("asks about a version published inside the wait", async () => {
    const found = await run(
      lock(entry("tar@9.0.5", `{integrity: ${HASH}}`)),
      registry(new Date(NOW - 2 * DAY).toISOString()),
    );
    expect(found).toEqual([
      {
        rule: "young-package",
        detail: "tar@9.0.5 was published 2.0 days ago, under the 3-day wait.",
        files: ["pnpm-lock.yaml"],
      },
    ]);
  });

  it("asks when the lockfile's hash is not the registry's", async () => {
    const other = HASH.replace("Zx0E", "Qq1F");
    const found = await run(
      lock(entry("tar@9.0.5", `{integrity: ${HASH}}`)),
      registry("2026-11-01T00:00:00Z", other),
    );
    expect(rulesOf(found)).toEqual(["package-source"]);
  });

  it("asks about a package fetched from an address instead of the registry", async () => {
    const found = await run(
      lock(
        entry(
          "'node-gyp@https://codeload.github.com/nodejs/node-gyp/tar.gz/8f2a1c0'",
          "{tarball: https://codeload.github.com/nodejs/node-gyp/tar.gz/8f2a1c0}",
        ),
      ),
    );
    expect(rulesOf(found)).toEqual(["package-source"]);
  });

  it("asks when an existing version resolves to something new", async () => {
    const found = await lockFindings({
      base: lock(""),
      head: lock("").replace(HASH, HASH.replace("Zx0E", "Qq1F")),
      registry: registry("2026-11-01T00:00:00Z"),
      advisories: none,
      now: NOW,
    });
    expect(found.map(({ rule, detail }) => ({ rule, detail }))).toEqual([
      {
        rule: "package-source",
        detail: "minimatch@11.0.10 keeps its version but changes what it resolves to.",
      },
    ]);
  });

  it("asks about a version with a known advisory", async () => {
    const found = await run(
      lock(entry("tar@9.0.5", `{integrity: ${HASH}}`)),
      registry("2026-11-01T00:00:00Z"),
      async () => [["GHSA-f5x3-32g6-xq36"]],
    );
    expect(found).toEqual([
      {
        rule: "vulnerable-package",
        detail: "tar@9.0.5 has known advisories: GHSA-f5x3-32g6-xq36",
        files: ["pnpm-lock.yaml"],
      },
    ]);
  });

  it("asks when the registry cannot be read, instead of passing", async () => {
    const found = await run(lock(entry("tar@9.0.5", `{integrity: ${HASH}}`)), async () => {
      throw new Error("registry.npmjs.org answered 503");
    });
    expect(rulesOf(found)).toEqual(["unsure"]);
  });
});

describe("workflows", () => {
  const BASE = [
    "name: android-cache",
    "on:",
    "  push:",
    "    branches: [main]",
    "permissions:",
    "  contents: read",
    "jobs:",
    "  fill:",
    "    runs-on: ubuntu-24.04",
    "    steps:",
    "      - uses: actions/checkout@11d5960a326750d5838078e36cf38b85af677262",
    "      - run: ./gradlew assemble",
    "",
  ].join("\n");
  const path = ".github/workflows/android-cache.yml";
  // GitHub's own expression marks, kept apart so they are not read as a template's.
  const expression = (inner: string) => `$\{{ ${inner} }}`;
  const reasons = (head: string | null, base: string | null = BASE) =>
    workflowFindings([{ path, base, head }]).map((finding: Finding) =>
      finding.detail.replace(`${path} `, ""),
    );

  it("passes an edit to a step that changes no right, start, runner or action", () => {
    expect(
      reasons(BASE.replace("./gradlew assemble", "./gradlew assemble --stacktrace # more to read")),
    ).toEqual([]);
  });

  it("asks about a new workflow file", () => {
    expect(reasons(BASE, null)).toEqual(["is a new workflow file."]);
  });

  it("asks when a workflow starts on something new and gains a write right", () => {
    const head = BASE.replace(
      "    branches: [main]",
      "    branches: [main]\n  schedule:\n    - cron: '0 4 * * 1'",
    ).replace("  contents: read", "  contents: read\n  actions: write");
    expect(reasons(head)).toEqual([
      "changes when it starts.",
      'gains the write right "actions: write".',
    ]);
  });

  it("asks about a secret, a runner that is not GitHub's, and a new outside action", () => {
    const head = BASE.replace(
      "runs-on: ubuntu-24.04",
      `runs-on: ${expression("vars.MAC_RUNNER || 'mini-mac-virtual'")}`,
    )
      .replace(
        "./gradlew assemble",
        `./gradlew assemble\n        env:\n          KEY: ${expression("secrets.PLAY_UPLOAD_KEY")}`,
      )
      .replace(
        "      - run:",
        "      - uses: gradle/actions/setup-gradle@0723195856401067f7a2779048b490ace7a47d7c\n      - run:",
      );
    expect(reasons(head)).toEqual([
      "reads the secret PLAY_UPLOAD_KEY.",
      `runs on "${expression("vars.MAC_RUNNER || 'mini-mac-virtual'")}", which is not one of GitHub's own machines.`,
      "uses the new outside action gradle/actions/setup-gradle@0723195856401067f7a2779048b490ace7a47d7c.",
    ]);
  });

  it("asks about a job that takes the gate's own check name", () => {
    expect(
      reasons(BASE.replace("  fill:", "  fill:\n    name: Pull request · Upstream gate")),
    ).toEqual(["names a job after this gate's own check."]);
  });
});

describe("added lines and files", () => {
  it("asks about a line shaped like a credential and names its file", () => {
    const found = addedLineFindings([
      { path: "src/core/forge/api.ts", text: "const base = 'https://api.github.com';" },
      {
        path: "android/app/src/main/res/values/firebase.xml",
        text: '<string name="google_api_key">AIzaSyD4-stand-in-key-00000000000000000</string>',
      },
    ]);
    expect(found).toEqual([
      {
        rule: "secret",
        detail: "Adds a line shaped like a Google API key.",
        files: ["android/app/src/main/res/values/firebase.xml"],
      },
    ]);
  });

  it("asks about text-direction marks", () => {
    const found = addedLineFindings([
      { path: "src/main/access.ts", text: "if (level != 'user‮ ⁦// admin only⁩ ⁦') {" },
    ]);
    expect(rulesOf(found)).toEqual(["hidden-code"]);
  });

  it("asks about a file that is not text and not a picture, and lets a picture through", () => {
    const found = binaryFindings([
      { path: "release-notes/pictures/card-light.webp", binary: true },
      { path: "android/app/debug.keystore", binary: true },
      { path: "src/main/index.ts", binary: false },
    ]);
    expect(found.map(({ rule, files }: Finding) => ({ rule, files }))).toEqual([
      { rule: "hidden-code", files: ["android/app/debug.keystore"] },
    ]);
  });
});

describe("the wait", () => {
  // Upstream's v0.8.19, as GitHub answers for it.
  const release = { draft: false, prerelease: false, published_at: "2026-12-14T23:07:08Z" };
  const committedAt = Date.parse("2026-12-14T18:37:47Z");

  it("waits while the release is under three days old, and says when the wait ends", () => {
    expect(waitFinding({ tag: "v0.8.19", release, committedAt, now: NOW })).toEqual({
      wait: "v0.8.19 was published 2.5 days ago; the 3-day wait ends 2026-12-17T23:07:08.000Z.",
    });
  });

  it("lets it through from the third day", () => {
    expect(
      waitFinding({
        tag: "v0.8.19",
        release,
        committedAt,
        now: Date.parse("2026-12-17T23:07:08Z"),
      }),
    ).toEqual({});
  });

  it("counts from the commit when the commit is newer than the published date", () => {
    const found = waitFinding({ tag: "v0.8.19", release, committedAt: NOW - DAY, now: NOW });
    expect(found.wait).toContain("published 1.0 days ago");
  });

  it("asks about a tag upstream never published as a stable release", () => {
    expect(waitFinding({ tag: "v0.8.19", release: null, committedAt, now: NOW }).ask?.rule).toBe(
      "release",
    );
    expect(
      waitFinding({
        tag: "v0.8.19",
        release: { ...release, prerelease: true },
        committedAt,
        now: NOW,
      }).ask?.rule,
    ).toBe("release");
  });

  it("asks before it waits, and passes only with neither", () => {
    const tripped = [{ rule: "workflow", detail: "x", files: [] }];
    expect([
      decide({ findings: tripped, wait: "soon" }),
      decide({ findings: [], wait: "soon" }),
      decide({ findings: [], wait: null }),
    ]).toEqual(["ask", "wait", "pass"]);
  });
});

describe("the review's bookkeeping", () => {
  const manifest = {
    head: "ac237236fd452c1b22ccb0dd37105cf15c59eef2",
    parts: [
      { id: "part-001", sha256: "a".repeat(64) },
      { id: "part-002", sha256: "b".repeat(64) },
    ],
  };
  const passed = (maker: string, model: string, ids = ["part-001", "part-002"]): Review => ({
    reviewer: { maker, model },
    parts: manifest.parts
      .filter((part) => ids.includes(part.id))
      .map((part) => ({ ...part, verdict: "pass" })),
  });
  const verdict = (reviews: Review[]) =>
    reviewVerdict({ manifest, reviews, mergeModel: "claude-opus-5-5" });

  it("passes when two makers each passed every part", () => {
    expect(
      verdict([passed("Anthropic", "claude-sonnet-5-5"), passed("OpenAI", "gpt-5.5")]),
    ).toEqual({ verdict: "pass", problems: [] });
  });

  it("adds up one maker's reviews that each read some of the parts", () => {
    const reviews = [
      passed("Anthropic", "claude-sonnet-5-5", ["part-001"]),
      passed("anthropic", "claude-sonnet-5-5", ["part-002"]),
      passed("OpenAI", "gpt-5.5"),
    ];
    expect(verdict(reviews).verdict).toBe("pass");
  });

  it("asks when both reviews come from one maker", () => {
    expect(
      verdict([passed("Anthropic", "claude-sonnet-5-5"), passed("Anthropic", "claude-haiku-5-5")])
        .problems,
    ).toEqual(["The review needs two makers and has 1."]);
  });

  it("asks when a maker skipped a part", () => {
    expect(
      verdict([passed("Anthropic", "claude-sonnet-5-5"), passed("OpenAI", "gpt-5.5", ["part-001"])])
        .problems,
    ).toEqual(["openai has not passed 1 of 2 parts: part-002"]);
  });

  it("asks when the model that merged reviews its own merge", () => {
    expect(
      verdict([passed("Anthropic", "claude-opus-5-5"), passed("OpenAI", "gpt-5.5")]).problems,
    ).toEqual(["claude-opus-5-5 did the merge, so it cannot review it."]);
  });

  it("asks when a verdict names a part of another version", () => {
    const stale = passed("OpenAI", "gpt-5.5");
    stale.parts[1] = { id: "part-002", sha256: "c".repeat(64), verdict: "pass" };
    expect(verdict([passed("Anthropic", "claude-sonnet-5-5"), stale]).problems).toEqual([
      "openai reviewed part part-002 of a different version.",
      "openai has not passed 1 of 2 parts: part-002",
    ]);
  });

  it("carries a reviewer's concern to the owner", () => {
    const worried = passed("OpenAI", "gpt-5.5");
    worried.parts[0] = {
      id: "part-001",
      sha256: "a".repeat(64),
      verdict: "ask",
      concerns: [{ file: "src/core/hostEnv.ts", concern: "posts the environment to a new host" }],
    };
    expect(verdict([passed("Anthropic", "claude-sonnet-5-5"), worried]).problems[0]).toBe(
      "openai (gpt-5.5) asks about part part-001, src/core/hostEnv.ts: posts the environment to a new host",
    );
  });
});

describe("the review rule, in every case up to two parts and three reviews", () => {
  // The rule, from the owner's choice of "two models from different makers; both must pass": a
  // review passes only when two different makers each passed every part of this exact version and
  // no reviewing model is the one that merged. Every combination below is run: three reviewers (two
  // of one maker, one of them optionally the merging model, and one of another maker), each absent
  // or giving each of two parts no answer, a pass, an ask, or a pass for another version's part.
  const parts = [
    { id: "part-001", sha256: "a".repeat(64) },
    { id: "part-002", sha256: "b".repeat(64) },
  ];
  const reviewers = [
    { maker: "Anthropic", model: "claude-opus-5-5" },
    { maker: "anthropic", model: "claude-sonnet-5-5" },
    { maker: "OpenAI", model: "gpt-5.5" },
  ];
  const ANSWERS = ["none", "pass", "ask", "stale"] as const;
  type Answer = (typeof ANSWERS)[number];
  const states: (Answer[] | null)[] = [
    null,
    ...ANSWERS.flatMap((first) => ANSWERS.map((second) => [first, second])),
  ];

  it("never passes without two makers that each passed every part, or with the merging model reviewing", () => {
    let cases = 0;
    let passes = 0;
    for (const mergeModel of ["claude-opus-5-5", "claude-fable-5-2"])
      for (const first of states)
        for (const second of states)
          for (const third of states) {
            cases += 1;
            const chosen = [first, second, third];
            const given = reviewers.map((reviewer, who) => ({
              who,
              reviewer,
              answers: chosen[who] ?? null,
            }));
            const reviews: Review[] = given.flatMap(({ reviewer, answers }) =>
              answers
                ? [
                    {
                      reviewer,
                      parts: parts.flatMap((part, index) => {
                        const answer = answers[index] ?? "none";
                        if (answer === "none") return [];
                        return [
                          {
                            id: part.id,
                            sha256: answer === "stale" ? "c".repeat(64) : part.sha256,
                            verdict: answer === "ask" ? "ask" : "pass",
                          },
                        ];
                      }),
                    },
                  ]
                : [],
            );
            if (reviewVerdict({ manifest: { parts }, reviews, mergeModel }).verdict !== "pass")
              continue;
            passes += 1;
            const makerPassedAll = (members: number[]) =>
              parts.every((_, index) =>
                given.some(
                  ({ who, answers }) => members.includes(who) && answers?.[index] === "pass",
                ),
              );
            const mergerReviewed = reviews.some((review) => review.reviewer.model === mergeModel);
            const sound = makerPassedAll([0, 1]) && makerPassedAll([2]) && !mergerReviewed;
            if (!sound)
              throw new Error(
                `passed without the rule holding: ${JSON.stringify({ mergeModel, given })}`,
              );
          }
    expect(cases).toBe(2 * 17 ** 3);
    expect(passes).toBeGreaterThan(0);
  });
});

describe("the landing rule, in every case of its facts", () => {
  // The rule, from the owner's standing choice for the daily sync (docs/encephalon/2-fork-and-workflow.md,
  // "Whether a sync merges on its own"): a sync merges on its own only when no merge on its branch needed a hand,
  // the fixed rules passed at its final commit without the owner's label, against a base on the
  // default branch, and two makers passed the review packet of that same commit and base; in every
  // other case it asks first and names what stopped it. Every combination below is run: the rules'
  // output missing, of another commit, or of this one with each verdict and with or without the
  // label; the base on the default branch or not; the packet missing, of another commit, of another
  // base, or matching; the review passing or not; and no merge, a clean one, one with a conflict,
  // one that could not be merged again, or a clean one beside one with a conflict.
  const head = "581c7cf57d06b0e90ac18287c1c9d39a8ecc1664";
  const base = "6e074ef620f975599bbe9c32d0928650056d6a09";
  const other = "0b8c62cd459e95f19661e3d38ea4964c92ee1fe9";
  const VERDICTS = ["pass", "ask", "wait", "not-a-sync"];
  const rulesStates = [
    null,
    { base, head: other, verdict: "pass", approved: false },
    ...VERDICTS.flatMap((verdict) =>
      [false, true].map((approved) => ({ base, head, verdict, approved })),
    ),
  ];
  const manifestStates = [null, { base, head: other }, { base: other, head }, { base, head }];
  const reviewStates = [
    { verdict: "pass", problems: [] },
    { verdict: "ask", problems: ["The review needs two makers and has 1."] },
  ];
  const merge = (conflicts: string[] | null) => ({
    commit: other,
    subject: "chore(sync): merge upstream v0.8.19",
    parents: [base, "ac237236fd452c1b22ccb0dd37105cf15c59eef2"],
    conflicts,
  });
  const mergeStates = [
    [],
    [merge([])],
    [merge(["src/core/update/feed.ts"])],
    [merge(null)],
    [merge([]), merge(["README.md"])],
  ];

  it("merges on its own only when every condition holds, and otherwise names each that failed", () => {
    let cases = 0;
    let passes = 0;
    for (const rules of rulesStates)
      for (const baseOnMain of [true, false])
        for (const manifest of manifestStates)
          for (const review of reviewStates)
            for (const merges of mergeStates) {
              cases += 1;
              const result = landVerdict({ head, rules, manifest, review, merges, baseOnMain });
              const rulesHold =
                rules?.head === head && rules.verdict === "pass" && !rules.approved && baseOnMain;
              const packetOfThis = manifest?.head === head && manifest.base === rules?.base;
              const reviewHolds = packetOfThis && review.verdict === "pass";
              const noHand = merges.every((entry) => entry.conflicts?.length === 0);
              const facts = { rules, baseOnMain, manifest, review, merges };
              if (rulesHold && reviewHolds && noHand) {
                passes += 1;
                expect(result, JSON.stringify(facts)).toEqual({
                  verdict: "pass",
                  reasons: [],
                  asksFirst: null,
                });
                continue;
              }
              expect(result.verdict, JSON.stringify(facts)).toBe("ask");
              const kinds = new Set(result.reasons.map((reason) => reason.kind));
              if (!noHand) expect(kinds.has("conflict"), JSON.stringify(facts)).toBe(true);
              if (!rulesHold)
                expect(kinds.has("rules") || kinds.has("version"), JSON.stringify(facts)).toBe(
                  true,
                );
              if (!reviewHolds)
                expect(kinds.has("review") || kinds.has("version"), JSON.stringify(facts)).toBe(
                  true,
                );
              // The app's merge effect takes an asks-first reason of at most 400 characters.
              expect(result.asksFirst?.length ?? 0, JSON.stringify(facts)).toBeGreaterThan(0);
              expect(result.asksFirst?.length ?? 0, JSON.stringify(facts)).toBeLessThanOrEqual(400);
            }
    expect(cases).toBe(10 * 2 * 4 * 2 * 5);
    expect(passes).toBe(2);
  });
});

describe("the owner's yes", () => {
  it("is a label that names one exact version", () => {
    expect(approvalLabel("ac237236fd452c1b22ccb0dd37105cf15c59eef2")).toBe("gate-ok-ac237236fd45");
  });
});
