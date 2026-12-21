// The upstream gate's fixed rules (docs/encephalon/2-fork-and-workflow.md, "The upstream gate").
// Every function here reads text it is handed and runs none of it: the gate
// decides about a release before any of the release's code is installed or
// started, so this file imports nothing beyond Node itself and must stay that
// way. A finding never fails a release by itself; it makes the sync ask.

export const WAIT_DAYS = 3;
export const UPSTREAM_REPO = "infinitary-labs/infinitary-apps";
export const UPSTREAM_URL = `https://github.com/${UPSTREAM_REPO}.git`;
export const STABLE_TAG = /^v\d+\.\d+\.\d+$/;
export const CHECK_NAME = "Pull request · Upstream gate";
export const APPROVAL_LABEL_PREFIX = "gate-ok-";

const DAY_MS = 24 * 60 * 60 * 1000;

/** The label that records the owner's yes for one exact version of a pull request. */
export const approvalLabel = (headSha) => `${APPROVAL_LABEL_PREFIX}${headSha.slice(0, 12)}`;

// What the app trusts and how it is signed.
const TRUST_PATHS = [
  /^packaging\//,
  /^electron-builder[^/]*\.ya?ml$/,
  /^src\/shared\/releaseRequirement\.ts$/,
  /^src\/core\/update\//,
  // Node's compile cache is read back as code without a signature check, so
  // the file that decides where it lives and whether it is on decides what
  // the signed app runs.
  /^src\/main\/compileCache\.ts$/,
  /^scripts\/mac-app-launcher\.m$/,
  /^src\/main\/host\/nativeSecrets\.ts$/,
  /^scripts\/[^/]*(codesign|notariz|notarize|signing)[^/]*$/,
  /^scripts\/sign-[^/]*$/,
  // The fork's own release and backup scripts, which upstream has no reason to touch.
  /^scripts\/encephalon/,
];

// The gate itself, and what the crew that runs it is told.
const GATE_PATHS = [
  /^\.infinitary\//,
  /^scripts\/encephalon\/gate\//,
  /^AGENTS\.md$/,
  /^CLAUDE\.md$/,
  /^\.claude\//,
  /^\.github\/workflows\/upstream-gate\.yml$/,
  /^\.github\/actions-event-policy\.json$/,
];

// A .gitattributes line can pick a merge driver that turns a conflict into a
// clean merge, or hide a file from a diff, so one at any depth asks.
const ATTRIBUTES_PATH = /(^|\/)\.gitattributes$/;
const REGISTRY_PATHS = [/(^|\/)\.npmrc$/, /(^|\/)\.pnpmfile\.[cm]?js$/, /^\.gitmodules$/];
// The Mac build compiles the bundled Tailscale helper with Go on the Mac that
// signs, fetching these modules and whichever Go toolchain go.mod names
// (scripts/build-tailscale.ts sets GOTOOLCHAIN=auto). The package rules read
// only the npm lockfile, so a change here asks.
const GO_PATHS = [/(^|\/)go\.(mod|sum|work)$/, /^scripts\/build-tailscale\.ts$/];

const finding = (rule, detail, files = []) => ({ rule, detail, files: [...new Set(files)].sort() });

/**
 * Rules decided by a path alone. `landing` is what the pull request changes on
 * the default branch; `upstream` is what the release changed since the last
 * one merged, so an edit the sync dropped from the merge still asks.
 */
export function pathFindings({ landing, upstream = [] }) {
  const all = [...landing, ...upstream];
  const paths = (patterns) =>
    all.filter((entry) => patterns.some((pattern) => pattern.test(entry.path))).map((entry) => entry.path);
  const out = [];
  const trust = paths(TRUST_PATHS);
  if (trust.length) out.push(finding("trust-and-signing", "Changes what the app trusts or how it is signed.", trust));
  const gate = paths(GATE_PATHS);
  if (gate.length) out.push(finding("gate-and-settings", "Changes the gate, the project's settings or the crew's instructions.", gate));
  const attributes = paths([ATTRIBUTES_PATH]);
  if (attributes.length)
    out.push(finding("git-attributes", "Changes .gitattributes, which can pick a merge driver or hide a file from a diff.", attributes));
  const registry = paths(REGISTRY_PATHS);
  if (registry.length)
    out.push(finding("package-source", "Changes where packages or submodules come from.", registry));
  const go = paths(GO_PATHS);
  if (go.length) out.push(finding("package-source", "Changes the Go modules or toolchain the Mac build fetches, which the package rules do not read.", go));
  const links = landing.filter((entry) => entry.mode === "160000").map((entry) => entry.path);
  if (links.length) out.push(finding("package-source", "Adds or moves a submodule.", links));
  const symlinks = landing.filter((entry) => entry.mode === "120000" && entry.status === "A").map((entry) => entry.path);
  if (symlinks.length) out.push(finding("hidden-code", "Adds a symbolic link.", symlinks));
  return out;
}

/** A .gitattributes already on the default branch that names a merge driver or hides diffs. */
export function attributeStateFindings(files) {
  const out = [];
  for (const { path, text } of files) {
    const bad = text
      .split("\n")
      .filter((line) => !line.trim().startsWith("#"))
      .filter((line) => /(^|\s)(merge(=\S+)?|-merge|-diff|binary|diff=\S+|filter=\S+)(\s|$)/.test(line));
    if (bad.length)
      out.push(finding("git-attributes", `${path} sets a merge driver, a filter or a hidden diff: ${bad[0].trim()}`, [path]));
  }
  return out;
}

const LIFECYCLE = ["preinstall", "install", "postinstall", "preprepare", "prepare", "postprepare"];

function json(text) {
  if (text === null) return {};
  return JSON.parse(text);
}

/** The indented block under one top-level key of a YAML file, comments and blank lines dropped. */
export function yamlBlock(text, key) {
  if (text === null) return [];
  const lines = text.split("\n");
  const start = lines.findIndex((line) => new RegExp(`^(['"]?)${key}\\1:`).test(line));
  if (start < 0) return [];
  const out = [lines[start].replace(/\s+#.*$/, "").trimEnd()];
  for (const line of lines.slice(start + 1)) {
    if (/^\S/.test(line) && !line.startsWith("#")) break;
    const kept = line.replace(/\s+#.*$/, "").trimEnd();
    if (kept.trim() && !kept.trim().startsWith("#")) out.push(kept);
  }
  return out;
}

/**
 * Install scripts: a lifecycle script of any package.json, a file the root
 * lifecycle scripts run, the list of packages allowed to run their own, and
 * the package manager's own version.
 */
export function installScriptFindings({ manifests, changedPaths, workspace }) {
  const out = [];
  const changed = new Set(changedPaths);
  for (const { path, base, head } of manifests) {
    if (head === null) continue;
    let before;
    let after;
    try {
      before = json(base);
      after = json(head);
    } catch {
      out.push(finding("unsure", `${path} is not readable as JSON.`, [path]));
      continue;
    }
    for (const name of LIFECYCLE) {
      const was = before.scripts?.[name];
      const now = after.scripts?.[name];
      if (was !== now && now !== undefined)
        out.push(finding("install-script", `${path} ${was === undefined ? "adds" : "changes"} its ${name} script: ${now}`, [path]));
    }
    const allowed = (pkg) => JSON.stringify([pkg.pnpm?.onlyBuiltDependencies ?? null, pkg.pnpm?.allowBuilds ?? null]);
    if (allowed(before) !== allowed(after))
      out.push(finding("install-script", `${path} changes which packages may run install scripts.`, [path]));
    if (before.packageManager !== after.packageManager && after.packageManager !== undefined)
      out.push(finding("install-script", `${path} changes the package manager to ${after.packageManager}.`, [path]));
    if (path === "package.json") {
      const ran = LIFECYCLE.flatMap((name) => String(after.scripts?.[name] ?? "").match(/[\w@.-]+(?:\/[\w@.-]+)+/g) ?? []);
      const touched = [...new Set(ran)].filter((file) => changed.has(file));
      if (touched.length) out.push(finding("install-script", "Changes a file the install scripts run.", touched));
    }
  }
  for (const key of ["allowBuilds", "onlyBuiltDependencies"]) {
    const was = yamlBlock(workspace.base, key).join("\n");
    const now = yamlBlock(workspace.head, key).join("\n");
    if (was !== now)
      out.push(finding("install-script", `pnpm-workspace.yaml changes ${key}, the packages allowed to run install scripts.`, ["pnpm-workspace.yaml"]));
  }
  return out;
}

/** The `packages:` section of a pnpm lockfile (version 9): key to its resolution line. */
export function parseLockPackages(text) {
  const packages = new Map();
  if (text === null) return packages;
  const lines = text.split("\n");
  let inside = false;
  let key = null;
  for (const line of lines) {
    if (/^\S/.test(line)) {
      inside = /^packages:\s*$/.test(line);
      key = null;
      continue;
    }
    if (!inside) continue;
    const entry = /^ {2}(\S.*):\s*$/.exec(line);
    if (entry) {
      key = entry[1].replace(/^(['"])(.*)\1$/, "$2");
      packages.set(key, "");
      continue;
    }
    const resolution = /^ {4}resolution:\s*(.*)$/.exec(line);
    if (resolution && key) packages.set(key, resolution[1].trim());
  }
  return packages;
}

/** Splits a lockfile key into a registry name and version, or null when it is not one. */
export function registryPackage(key) {
  const at = key.lastIndexOf("@");
  if (at <= 0) return null;
  const name = key.slice(0, at);
  const version = key.slice(at + 1);
  if (!/^(@[a-z0-9][\w.-]*\/)?[a-z0-9][\w.-]*$/i.test(name)) return null;
  if (!/^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?(\+[0-9A-Za-z.-]+)?$/.test(version)) return null;
  return { name, version };
}

async function inBatches(items, size, run) {
  const out = [];
  for (let i = 0; i < items.length; i += size) out.push(...(await Promise.all(items.slice(i, i + size).map(run))));
  return out;
}

/**
 * New package versions: each must come from the npm registry with the hash the
 * registry itself gives, be older than the wait, and carry no known advisory.
 * `registry(name)` answers the registry's document for a package and
 * `advisories(list)` the advisory ids for each name and version, in order.
 */
export async function lockFindings({ base, head, registry, advisories, now, waitDays = WAIT_DAYS }) {
  const before = parseLockPackages(base);
  const after = parseLockPackages(head);
  const out = [];
  if (head !== null && after.size === 0)
    return [finding("unsure", "pnpm-lock.yaml lists no packages the gate can read.", ["pnpm-lock.yaml"])];
  const fresh = [];
  for (const [key, resolution] of after) {
    if (before.get(key) === resolution) continue;
    if (before.has(key)) {
      out.push(finding("package-source", `${key} keeps its version but changes what it resolves to.`, ["pnpm-lock.yaml"]));
      continue;
    }
    const pkg = registryPackage(key);
    const integrity = /^\{integrity:\s*(sha512-[A-Za-z0-9+/=]+)\}$/.exec(resolution);
    if (!pkg || !integrity) {
      out.push(finding("package-source", `${key} does not come from the npm registry with a hash: ${resolution || "no resolution"}`, ["pnpm-lock.yaml"]));
      continue;
    }
    fresh.push({ key, ...pkg, integrity: integrity[1] });
  }
  const checked = await inBatches(fresh, 8, async (pkg) => {
    try {
      const doc = await registry(pkg.name);
      const published = doc?.time?.[pkg.version];
      const hash = doc?.versions?.[pkg.version]?.dist?.integrity;
      if (!published || !hash) return finding("package-source", `${pkg.key} is not on the npm registry.`, ["pnpm-lock.yaml"]);
      if (hash !== pkg.integrity)
        return finding("package-source", `${pkg.key} has a hash that differs from the npm registry's.`, ["pnpm-lock.yaml"]);
      const age = (now - Date.parse(published)) / DAY_MS;
      if (!(age >= waitDays))
        return finding("young-package", `${pkg.key} was published ${age.toFixed(1)} days ago, under the ${waitDays}-day wait.`, ["pnpm-lock.yaml"]);
      return null;
    } catch (error) {
      return finding("unsure", `Could not read ${pkg.key} from the npm registry: ${error.message}`, ["pnpm-lock.yaml"]);
    }
  });
  out.push(...checked.filter(Boolean));
  if (fresh.length) {
    try {
      const known = await advisories(fresh.map(({ name, version }) => ({ name, version })));
      fresh.forEach((pkg, index) => {
        if (known[index]?.length)
          out.push(finding("vulnerable-package", `${pkg.key} has known advisories: ${known[index].slice(0, 5).join(", ")}`, ["pnpm-lock.yaml"]));
      });
    } catch (error) {
      out.push(finding("unsure", `Could not read the advisory list: ${error.message}`, ["pnpm-lock.yaml"]));
    }
  }
  return out;
}

const HOSTED_RUNNER = /^(ubuntu|macos|windows)-[\w.-]+$/;

function workflowFacts(text) {
  const lines = (text ?? "").split("\n").filter((line) => !line.trim().startsWith("#"));
  const count = (pattern) => lines.filter((line) => pattern.test(line)).length;
  const set = (pattern) => new Set(lines.flatMap((line) => [...line.matchAll(pattern)].map((match) => match[1])));
  return {
    writes: lines
      .filter((line) => /^\s*-?\s*[\w-]+:\s*write\s*$|permissions:\s*write-all/.test(line.replace(/\s+#.*$/, "")))
      .map((line) => line.replace(/\s+#.*$/, "").trim()),
    secrets: set(/\bsecrets\s*(?:\.\s*|\[\s*['"])([A-Za-z_][\w-]*)/g),
    inherits: count(/secrets:\s*inherit/),
    runners: new Set(
      lines.flatMap((line) => {
        const match = /^\s*-?\s*runs-on:\s*(.*)$/.exec(line);
        return match ? [match[1].replace(/\s+#.*$/, "").trim() || "(a list or group on the next lines)"] : [];
      }),
    ),
    selfHosted: count(/self-hosted/),
    fromMain: count(/pull_request_target|workflow_run/),
    uses: set(/^\s*-?\s*uses:\s*['"]?([^\s'"#]+)/g),
    gateName: count(/upstream gate/i),
  };
}

const tally = (items) => items.reduce((map, item) => map.set(item, (map.get(item) ?? 0) + 1), new Map());
const actionOwner = (use) => (use.startsWith("docker://") ? use : use.split("@")[0].split("/").slice(0, 2).join("/"));

/**
 * Workflows and the project's own actions: a new file, a changed start
 * condition, a new write right, secret, runner that is not GitHub's own,
 * outside action, or a job that takes this gate's name.
 */
export function workflowFindings(files) {
  const out = [];
  const known = new Set(files.flatMap(({ base }) => [...workflowFacts(base).uses].map(actionOwner)));
  for (const { path, base, head } of files) {
    if (head === null || base === head) continue;
    const isWorkflow = /^\.github\/workflows\/[^/]+\.ya?ml$/.test(path);
    if (base === null) {
      out.push(finding("workflow", `${path} is a new ${isWorkflow ? "workflow" : "action"} file.`, [path]));
      continue;
    }
    const was = workflowFacts(base);
    const now = workflowFacts(head);
    const reasons = [];
    if (isWorkflow && yamlBlock(base, "on").join("\n") !== yamlBlock(head, "on").join("\n")) reasons.push("changes when it starts");
    const wrote = tally(was.writes);
    for (const [line, times] of tally(now.writes)) if (times > (wrote.get(line) ?? 0)) reasons.push(`gains the write right "${line}"`);
    for (const name of now.secrets) if (!was.secrets.has(name)) reasons.push(`reads the secret ${name}`);
    if (now.inherits > was.inherits) reasons.push("passes every secret to another workflow");
    for (const runner of now.runners)
      if (!was.runners.has(runner) && !HOSTED_RUNNER.test(runner)) reasons.push(`runs on "${runner}", which is not one of GitHub's own machines`);
    if (now.selfHosted > was.selfHosted) reasons.push("names a self-hosted runner");
    if (now.fromMain > was.fromMain) reasons.push("starts from the default branch on outside events");
    for (const use of now.uses) {
      const owner = actionOwner(use);
      const trusted = use.startsWith("./") || /^(actions|github)\//.test(owner);
      if (!was.uses.has(use) && !trusted && !known.has(owner)) reasons.push(`uses the new outside action ${use}`);
    }
    if (now.gateName > was.gateName) reasons.push("names a job after this gate's own check");
    for (const reason of reasons) out.push(finding("workflow", `${path} ${reason}.`, [path]));
  }
  return out;
}

const SECRET_SHAPES = [
  ["a private key", /-----BEGIN (?:[A-Z]+ )*PRIVATE KEY-----/],
  ["an AWS access key", /\bAKIA[0-9A-Z]{16}\b/],
  ["a GitHub token", /\b(?:gh[pousr]_[A-Za-z0-9]{36,}|github_pat_[A-Za-z0-9_]{60,})\b/],
  ["a Slack token", /\bxox[baprs]-[A-Za-z0-9-]{20,}/],
  ["a Google API key", /\bAIza[0-9A-Za-z_-]{35}\b/],
  ["an npm token", /\bnpm_[A-Za-z0-9]{36}\b/],
  ["a GitLab token", /\bglpat-[A-Za-z0-9_-]{20,}/],
  ["an AI provider key", /\bsk-(?:ant-|proj-)[A-Za-z0-9_-]{32,}/],
];
// Marks that reorder how a line is drawn, so the code a reviewer reads is not the code that runs.
const BIDI = /[‪-‮⁦-⁩]/;

/** Added lines that look like a credential or that reorder their own text. */
export function addedLineFindings(added) {
  const secrets = new Map();
  const bidi = [];
  for (const { path, text } of added) {
    for (const [kind, shape] of SECRET_SHAPES) {
      if (shape.test(text)) secrets.set(kind, [...(secrets.get(kind) ?? []), path]);
    }
    if (BIDI.test(text)) bidi.push(path);
  }
  const out = [...secrets].map(([kind, files]) => finding("secret", `Adds a line shaped like ${kind}.`, files));
  if (bidi.length) out.push(finding("hidden-code", "Adds text-direction marks that can make code read differently from how it runs.", bidi));
  return out;
}

const MEDIA = /\.(png|jpe?g|gif|webp|ico|icns|bmp|tiff?|woff2?|ttf|otf|eot|mp3|mp4|m4a|wav|ogg|webm|mov|pdf|riv|lottie)$/i;

/** Added or changed files that are not text and are not a picture, font or recording. */
export function binaryFindings(files) {
  const opaque = files.filter(({ path, binary }) => binary && !MEDIA.test(path)).map(({ path }) => path);
  return opaque.length ? [finding("hidden-code", "Adds or changes a file that is not text and is not a picture, font or recording.", opaque)] : [];
}

/**
 * The wait: a release counts from when upstream published it, or from its
 * commit when that is later, since a commit's own date is whatever its author
 * wrote.
 */
export function waitFinding({ tag, release, committedAt, now, waitDays = WAIT_DAYS }) {
  if (!release || release.draft || release.prerelease || !release.published_at)
    return { ask: finding("release", `${tag} has no published stable release upstream.`) };
  const since = Math.max(Date.parse(release.published_at), committedAt);
  const age = (now - since) / DAY_MS;
  if (!(age >= waitDays)) {
    const ready = new Date(since + waitDays * DAY_MS).toISOString();
    return { wait: `${tag} was published ${age.toFixed(1)} days ago; the ${waitDays}-day wait ends ${ready}.` };
  }
  return {};
}

/** One verdict from everything found: ask wins over wait, wait over pass. */
export function decide({ findings, wait }) {
  if (findings.length) return "ask";
  return wait ? "wait" : "pass";
}

/**
 * The review's bookkeeping: every part of the review packet is passed by two
 * reviewers from different makers, neither of them the model that merged.
 * It checks that the reading was complete, never the reading itself.
 */
export function reviewVerdict({ manifest, reviews, mergeModel }) {
  const problems = [];
  const makers = new Map();
  for (const review of reviews) {
    const maker = String(review.reviewer?.maker ?? "").trim().toLowerCase();
    const model = String(review.reviewer?.model ?? "").trim();
    if (!maker || !model) {
      problems.push("A review does not name its maker and model.");
      continue;
    }
    if (model.toLowerCase() === String(mergeModel).trim().toLowerCase())
      problems.push(`${model} did the merge, so it cannot review it.`);
    const passed = makers.get(maker) ?? new Set();
    makers.set(maker, passed);
    for (const part of review.parts ?? []) {
      const expected = manifest.parts.find((candidate) => candidate.id === part.id);
      if (!expected || expected.sha256 !== part.sha256) {
        problems.push(`${maker} reviewed part ${part.id} of a different version.`);
        continue;
      }
      if (part.verdict === "pass") passed.add(part.id);
      else
        for (const concern of part.concerns?.length ? part.concerns : [{ concern: "no reason given" }])
          problems.push(`${maker} (${model}) asks about part ${part.id}${concern.file ? `, ${concern.file}` : ""}: ${concern.concern}`);
    }
  }
  if (makers.size < 2) problems.push(`The review needs two makers and has ${makers.size}.`);
  for (const [maker, passed] of makers) {
    const missing = manifest.parts.filter((part) => !passed.has(part.id)).map((part) => part.id);
    if (missing.length) problems.push(`${maker} has not passed ${missing.length} of ${manifest.parts.length} parts: ${missing.slice(0, 12).join(", ")}`);
  }
  return { verdict: problems.length ? "ask" : "pass", problems };
}

const files = (count) => `${count} ${count === 1 ? "file" : "files"}`;

const RULES_ANSWERS = {
  ask: ["The fixed rules asked at this version, so it needs the owner's label.", "the fixed rules asked, so it needs the owner's label"],
  wait: ["The release is still in its wait.", "the release is still in its wait"],
  "not-a-sync": ["The fixed rules found no upstream release in this change.", "the fixed rules found no upstream release in it"],
};

/**
 * Whether an upstream sync merges on its own: the owner chose that it does
 * only when its merge needed no hand, the fixed rules passed without the
 * owner's label and two makers passed the review, all at the commit that
 * merges; in every other case the owner clicks the merge. Every fact here
 * is read from git or from the gate's own output for that commit, never from
 * what a worker says about them, and anything unread asks.
 */
export function landVerdict({ head, rules, manifest, review, merges, baseOnMain }) {
  const reasons = [];
  const ask = (kind, detail, short, files = []) => reasons.push({ kind, detail, short, files });
  const versions = "the gate's readings are not all of this version";
  const clashed = new Set();
  for (const { commit, subject, conflicts } of merges) {
    const named = `Merge ${commit.slice(0, 12)} (${subject})`;
    if (conflicts === null) ask("conflict", `${named} could not be merged again to see whether it had conflicts.`, "a merge could not be checked for conflicts");
    else if (conflicts.length) {
      for (const path of conflicts) clashed.add(path);
      ask("conflict", `${named} had conflicts in ${files(conflicts.length)}, resolved by hand on this branch.`, null, conflicts);
    }
  }
  if (!rules || rules.head !== head) ask("version", "The fixed rules were not run on this version.", versions);
  else if (rules.approved) ask("rules", "The fixed rules passed only on the owner's label.", RULES_ANSWERS.ask[1]);
  else if (rules.verdict !== "pass") {
    const [detail, short] = RULES_ANSWERS[rules.verdict] ?? [`The fixed rules answered ${rules.verdict}.`, `the fixed rules answered ${rules.verdict}`];
    ask("rules", detail, short);
  }
  if (rules && !baseOnMain)
    ask("version", `The fixed rules read this version against ${String(rules.base).slice(0, 12)}, which is not on the default branch.`, versions);
  if (!manifest || !rules || manifest.head !== head || manifest.base !== rules.base)
    ask("version", "The review packet is not of this version against the base the fixed rules read.", versions);
  else if (review?.verdict !== "pass")
    for (const problem of review?.problems?.length ? review.problems : ["The review did not pass."])
      ask("review", problem, "the review is not a two-maker pass of this version");
  const shorts = new Set(reasons.map((reason) => reason.short).filter(Boolean));
  const summary = [...(clashed.size ? [`the sync resolved conflicts in ${files(clashed.size)}`] : []), ...shorts];
  return {
    verdict: reasons.length ? "ask" : "pass",
    reasons: reasons.map(({ kind, detail, files }) => ({ kind, detail, files })),
    asksFirst: reasons.length ? `The upstream gate leaves this merge to the owner's click: ${summary.join("; ")}.` : null,
  };
}
