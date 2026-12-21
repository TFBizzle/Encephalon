#!/usr/bin/env node
// The upstream gate (docs/encephalon/2-fork-and-workflow.md, "The upstream gate").
//
//   node scripts/encephalon/gate/gate.mjs rules  --base <commit> --head <commit> [--pull <n> --repo <owner/name>] [--json <file>]
//   node scripts/encephalon/gate/gate.mjs packet --base <commit> --head <commit> --out <folder>
//   node scripts/encephalon/gate/gate.mjs review --manifest <file> --merge-model <id> <review.json>...
//   node scripts/encephalon/gate/gate.mjs land   --head <commit> --rules <rules.json> --manifest <file> --merge-model <id> [--main <ref>] [--json <file>] <review.json>...
//
// It reads commits as data through git and never checks out, installs or runs
// what it reads, so run the copy on the default branch, never a release's own.
// Exit status: 0 pass, 2 wait, 3 ask, 1 the gate itself failed (treat as ask).
// For land, 0 is the one answer that lets a sync merge on its own.

import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  addedLineFindings,
  approvalLabel,
  attributeStateFindings,
  binaryFindings,
  decide,
  installScriptFindings,
  landVerdict,
  lockFindings,
  pathFindings,
  reviewVerdict,
  STABLE_TAG,
  UPSTREAM_REPO,
  UPSTREAM_URL,
  waitFinding,
  workflowFindings,
} from "./rules.mjs";

const UPSTREAM_REFS = "refs/gate-upstream";
// Lines of diff in one part of the review packet: small enough to read whole in one sitting.
const PART_LINES = 3000;

function git(args, { allowFail = false, encoding = "utf8" } = {}) {
  // quotePath off keeps paths as written; no external diff or text conversion
  // may run, since either is a program the repository's own settings choose.
  const ran = spawnSync("git", ["-c", "core.quotePath=false", ...args], { encoding, maxBuffer: 2 ** 31 - 1 });
  if (ran.error) throw ran.error;
  if (ran.status !== 0 && !allowFail) throw new Error(`git ${args.slice(0, 3).join(" ")} failed: ${String(ran.stderr).trim()}`);
  return ran.status === 0 ? ran.stdout : null;
}

const DIFF = ["diff", "--text", "--no-ext-diff", "--no-textconv", "--no-renames", "--no-color"];
const show = (rev, path) => git(["show", `${rev}:${path}`], { allowFail: true });
const commit = (rev) => git(["rev-parse", "--verify", `${rev}^{commit}`]).trim();
const isAncestor = (older, newer) => spawnSync("git", ["merge-base", "--is-ancestor", older, newer]).status === 0;
const count = (args) => Number(git(["rev-list", "--count", ...args]).trim());

/** Files that differ between two commits, with the mode and blob each ends at. */
function changed(base, head) {
  const fields = git(["diff", "--raw", "-z", "--no-renames", "--no-abbrev", base, head]).split("\0");
  const out = [];
  for (let i = 0; i + 1 < fields.length; i += 2) {
    const [, mode, , blob, status] = fields[i].slice(1).split(" ");
    out.push({ path: fields[i + 1], mode, blob, status });
  }
  return out;
}

function addedLines(base, head) {
  const out = [];
  let path = null;
  for (const line of git([...DIFF, "-U0", base, head]).split("\n")) {
    if (line.startsWith("+++ ")) path = line === "+++ /dev/null" ? null : line.slice(6).replace(/\t$/, "");
    else if (line.startsWith("+") && path) out.push({ path, text: line.slice(1) });
  }
  return out;
}

const isBinary = (blob) => git(["cat-file", "blob", blob], { encoding: "buffer" }).subarray(0, 8000).includes(0);

async function getJson(url, init = {}) {
  const headers = { accept: "application/json", "user-agent": "upstream-gate", ...init.headers };
  if (url.startsWith("https://api.github.com/") && process.env.GITHUB_TOKEN) headers.authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
  const answer = await fetch(url, { ...init, headers, signal: AbortSignal.timeout(60_000) });
  if (answer.status === 404) return null;
  if (!answer.ok) throw new Error(`${new URL(url).host} answered ${answer.status}`);
  return answer.json();
}

const registry = (name) => getJson(`https://registry.npmjs.org/${name.replace("/", "%2f")}`);

async function advisories(packages) {
  const answer = await getJson("https://api.osv.dev/v1/querybatch", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ queries: packages.map(({ name, version }) => ({ package: { name, ecosystem: "npm" }, version })) }),
  });
  return packages.map((_, index) => (answer?.results?.[index]?.vulns ?? []).map((vuln) => vuln.id));
}

/** The owner's yes for this exact version: the label is on the pull request and the owner put it there. */
async function ownerApproved({ repo, pull, head }) {
  const label = approvalLabel(head);
  const owner = repo.split("/")[0];
  const issue = await getJson(`https://api.github.com/repos/${repo}/issues/${pull}`);
  if (!issue?.labels?.some((entry) => entry.name === label)) return false;
  let last = null;
  for (let page = 1; page <= 20; page++) {
    const events = await getJson(`https://api.github.com/repos/${repo}/issues/${pull}/events?per_page=100&page=${page}`);
    for (const event of events ?? []) if (event.event === "labeled" && event.label?.name === label) last = event;
    if (!events || events.length < 100) break;
  }
  return last?.actor?.login === owner;
}

/** Which upstream release, if any, a change brings in. */
function findRelease(base, head) {
  const tags = git(["for-each-ref", "--format=%(refname)", `${UPSTREAM_REFS}/tags`])
    .split("\n")
    .filter((ref) => STABLE_TAG.test(ref.slice(`${UPSTREAM_REFS}/tags/`.length)));
  const brought = tags.filter((ref) => isAncestor(ref, head) && !isAncestor(ref, base));
  const names = brought.map((ref) => ref.slice(`${UPSTREAM_REFS}/tags/`.length));
  const outside = ["--not", `--glob=${UPSTREAM_REFS}/*`];
  const own = [head, `^${base}`, ...brought.map((ref) => `^${ref}`)];
  // A commit of this change that upstream also holds, beyond the release
  // tags, is upstream code no release and no wait covers.
  const unreleased = count(own) - count([...own, ...outside]);
  return { tags: names, refs: brought, unreleased };
}

function fetchUpstream(options) {
  if (!options["no-fetch"])
    git(["fetch", "--quiet", "--no-tags", "--force", options["upstream-url"] ?? UPSTREAM_URL, `+refs/tags/*:${UPSTREAM_REFS}/tags/*`, `+refs/heads/main:${UPSTREAM_REFS}/main`]);
}

async function rules(options) {
  const base = commit(options.base);
  const head = commit(options.head);
  fetchUpstream(options);
  const now = options.now ? Date.parse(options.now) : Date.now();
  const release = findRelease(base, head);
  const result = { base, head, release: release.tags[0] ?? null, findings: [], wait: null, approved: false };

  if (release.unreleased) result.findings.push({ rule: "release", detail: `Brings in ${release.unreleased} upstream commits that belong to no stable release.`, files: [] });
  if (release.tags.length > 1) result.findings.push({ rule: "release", detail: `Brings in more than one release: ${release.tags.join(", ")}.`, files: [] });
  if (release.tags.length === 0 && !release.unreleased) return finish({ ...result, verdict: "not-a-sync" }, options);

  const landing = changed(base, head);
  const upstream = release.refs.length === 1 ? changed(git(["merge-base", base, release.refs[0]]).trim(), release.refs[0]) : [];
  const live = landing.filter((entry) => entry.status !== "D");
  const pair = (path) => ({ path, base: show(base, path), head: show(head, path) });

  result.findings.push(...pathFindings({ landing, upstream }));
  result.findings.push(
    ...attributeStateFindings(
      git(["ls-tree", "-r", "--name-only", base])
        .split("\n")
        .filter((path) => /(^|\/)\.gitattributes$/.test(path))
        .map((path) => ({ path, text: show(base, path) ?? "" })),
    ),
  );
  result.findings.push(
    ...installScriptFindings({
      manifests: live.filter(({ path }) => /(^|\/)package\.json$/.test(path)).map(({ path }) => pair(path)),
      changedPaths: landing.map(({ path }) => path),
      workspace: pair("pnpm-workspace.yaml"),
    }),
  );
  if (landing.some(({ path }) => path === "pnpm-lock.yaml"))
    result.findings.push(...(await lockFindings({ ...pair("pnpm-lock.yaml"), registry, advisories, now })));
  const ciFiles = git(["ls-tree", "-r", "--name-only", base, head, "--", ".github"])
    .split("\n")
    .filter((path) => /^\.github\/(workflows|actions)\/.+\.ya?ml$/.test(path));
  result.findings.push(...workflowFindings([...new Set(ciFiles)].map(pair)));
  const files = live.filter(({ mode }) => mode.startsWith("100")).map(({ path, blob }) => ({ path, binary: isBinary(blob) }));
  const opaque = new Set(files.filter(({ binary }) => binary).map(({ path }) => path));
  result.findings.push(...addedLineFindings(addedLines(base, head).filter(({ path }) => !opaque.has(path))));
  result.findings.push(...binaryFindings(files));

  if (release.refs.length === 1) {
    const tag = release.tags[0];
    const committedAt = Number(git(["show", "-s", "--format=%ct", release.refs[0]]).trim()) * 1000;
    try {
      const published = await getJson(`https://api.github.com/repos/${UPSTREAM_REPO}/releases/tags/${tag}`);
      const waited = waitFinding({ tag, release: published, committedAt, now });
      if (waited.ask) result.findings.push(waited.ask);
      result.wait = waited.wait ?? null;
    } catch (error) {
      result.findings.push({ rule: "unsure", detail: `Could not read when ${tag} was published: ${error.message}`, files: [] });
    }
  }

  result.verdict = decide(result);
  if (result.verdict !== "pass" && options.pull && options.repo) {
    result.approved = await ownerApproved({ repo: options.repo, pull: options.pull, head });
    if (result.approved) result.verdict = "pass";
  }
  return finish(result, options);
}

function finish(result, options) {
  const lines = [];
  const say = (line = "") => lines.push(line);
  if (result.verdict === "not-a-sync") say("Pass: this change brings in no upstream release, so the gate has nothing to check.");
  else {
    say(`Release ${result.release ?? "(none)"}: ${result.verdict}${result.approved ? `, on the owner's yes for this version (label ${approvalLabel(result.head)})` : ""}.`);
    if (result.wait) say(`Wait: ${result.wait}`);
    for (const { rule, detail, files } of result.findings) {
      say(`- [${rule}] ${detail}`);
      for (const file of files.slice(0, 20)) say(`    ${file}`);
      if (files.length > 20) say(`    and ${files.length - 20} more`);
    }
    if (result.verdict === "ask" && !result.approved) say(`To let this version through, the owner adds the label ${approvalLabel(result.head)} to its pull request.`);
  }
  console.log(lines.join("\n"));
  if (options.json) writeFileSync(options.json, `${JSON.stringify(result, null, 2)}\n`);
  if (process.env.GITHUB_STEP_SUMMARY) writeFileSync(process.env.GITHUB_STEP_SUMMARY, `## Upstream gate\n\n\`\`\`\n${lines.join("\n")}\n\`\`\`\n`, { flag: "a" });
  return { pass: 0, "not-a-sync": 0, wait: 2, ask: 3 }[result.verdict];
}

/**
 * The review packet: every changed line of the change as text, cut into parts
 * a reviewer reads whole, each with a hash so a verdict names what it read.
 * The lockfile is left to the package rules, which check every entry of it.
 */
function packet(options) {
  const base = commit(options.base);
  const head = commit(options.head);
  const out = options.out;
  mkdirSync(out, { recursive: true });
  const seen = new Map();
  const parts = [];
  const sameAs = [];
  let current = { files: [], text: [], lines: 0 };
  const close = () => {
    if (!current.files.length) return;
    const id = `part-${String(parts.length + 1).padStart(3, "0")}`;
    const text = current.text.join("");
    writeFileSync(join(out, `${id}.diff`), text);
    parts.push({ id, file: `${id}.diff`, sha256: createHash("sha256").update(text).digest("hex"), lines: current.lines, files: current.files });
    current = { files: [], text: [], lines: 0 };
  };
  for (const entry of changed(base, head)) {
    if (entry.path === "pnpm-lock.yaml") continue;
    const before = git(["rev-parse", "--verify", "--quiet", `${base}:${entry.path}`], { allowFail: true })?.trim() ?? "none";
    const change = `${before} ${entry.blob} ${entry.mode}`;
    if (seen.has(change) && entry.status !== "D") {
      // The same edit to the same content, as in a file the build copies to several places.
      sameAs.push({ path: entry.path, sameAs: seen.get(change) });
      continue;
    }
    seen.set(change, entry.path);
    const text = git([...DIFF, base, head, "--", entry.path]);
    const lines = text.split("\n").length;
    if (current.lines && current.lines + lines > PART_LINES) close();
    current.files.push(entry.path);
    current.text.push(text);
    current.lines += lines;
  }
  close();
  const manifest = { base, head, parts, sameAs, notInPacket: ["pnpm-lock.yaml"] };
  writeFileSync(join(out, "manifest.json"), `${JSON.stringify(manifest, null, 2)}\n`);
  console.log(`${parts.length} parts, ${parts.reduce((sum, part) => sum + part.lines, 0)} lines, in ${out}`);
  return 0;
}

function review(options, files) {
  const manifest = JSON.parse(readFileSync(options.manifest, "utf8"));
  const result = reviewVerdict({ manifest, reviews: files.map((file) => JSON.parse(readFileSync(file, "utf8"))), mergeModel: options["merge-model"] });
  console.log(`Review of ${manifest.head}: ${result.verdict}.`);
  for (const problem of result.problems) console.log(`- ${problem}`);
  return result.verdict === "pass" ? 0 : 3;
}

/**
 * The change's own merges, never upstream's: each is merged again from its
 * two parents, and a merge git could not make by itself is one a hand
 * resolved. A merge of more than two parents is not read, so it asks.
 */
function ownMerges(base, head) {
  return git(["rev-list", "--merges", "--parents", head, `^${base}`, "--not", `--glob=${UPSTREAM_REFS}/*`])
    .split("\n")
    .filter(Boolean)
    .map((line) => {
      const [merge, ...parents] = line.split(" ");
      const subject = git(["show", "-s", "--format=%s", merge]).trim();
      return { commit: merge, subject, parents, conflicts: parents.length === 2 ? conflictsOf(parents) : null };
    });
}

function conflictsOf([ours, theirs]) {
  const ran = spawnSync("git", ["-c", "core.quotePath=false", "merge-tree", "--write-tree", "--name-only", "--no-messages", "-z", ours, theirs], {
    encoding: "utf8",
    maxBuffer: 2 ** 31 - 1,
  });
  // 0 is a clean merge and 1 a merge with conflicts, its tree first and the conflicted paths after it.
  if (ran.status === 0) return [];
  if (ran.status === 1) return ran.stdout.split("\0").slice(1).filter(Boolean);
  return null;
}

const readJson = (file) => JSON.parse(readFileSync(file, "utf8"));

/**
 * Whether the sync may merge on its own, read at the commit that merges
 * from git and from the gate's own output for that commit (`landVerdict`).
 */
function land(options, files) {
  const head = commit(options.head);
  const main = commit(options.main ?? "origin/main");
  fetchUpstream(options);
  const rules = readJson(options.rules);
  const manifest = readJson(options.manifest);
  const review = reviewVerdict({ manifest, reviews: files.map(readJson), mergeModel: options["merge-model"] });
  const base = git(["rev-parse", "--verify", "--quiet", `${rules.base}^{commit}`], { allowFail: true })?.trim();
  const result = landVerdict({
    head,
    rules,
    manifest,
    review,
    merges: ownMerges(base ?? git(["merge-base", main, head]).trim(), head),
    baseOnMain: Boolean(base) && isAncestor(base, main),
  });
  const lines = [];
  if (result.verdict === "pass")
    lines.push(`Merges on its own: ${head.slice(0, 12)} brings in ${rules.release} with no conflict, the fixed rules passed without the owner's label, and two makers passed every part of its review.`);
  else {
    lines.push(`Waits for the owner's click: ${head.slice(0, 12)} brings in ${rules.release ?? "no single release"}.`);
    for (const { kind, detail, files: paths } of result.reasons) {
      lines.push(`- [${kind}] ${detail}`);
      for (const path of paths.slice(0, 20)) lines.push(`    ${path}`);
      if (paths.length > 20) lines.push(`    and ${paths.length - 20} more`);
    }
    lines.push(`asks first: ${result.asksFirst}`);
  }
  console.log(lines.join("\n"));
  if (options.json) writeFileSync(options.json, `${JSON.stringify({ head, main, ...result }, null, 2)}\n`);
  return result.verdict === "pass" ? 0 : 3;
}

function parse(argv) {
  const options = {};
  const rest = [];
  for (let i = 0; i < argv.length; i++) {
    if (!argv[i].startsWith("--")) rest.push(argv[i]);
    else if (argv[i] === "--no-fetch") options["no-fetch"] = true;
    else options[argv[i].slice(2)] = argv[++i];
  }
  return { options, rest };
}

const [command, ...argv] = process.argv.slice(2);
const { options, rest } = parse(argv);
const need = (...names) => {
  for (const name of names) if (!options[name]) throw new Error(`${command} needs --${name}`);
};
try {
  if (command === "rules") {
    need("base", "head");
    process.exitCode = await rules(options);
  } else if (command === "packet") {
    need("base", "head", "out");
    process.exitCode = packet(options);
  } else if (command === "review") {
    need("manifest", "merge-model");
    process.exitCode = review(options, rest);
  } else if (command === "land") {
    need("head", "rules", "manifest", "merge-model");
    process.exitCode = land(options, rest);
  } else throw new Error("Use rules, packet, review or land.");
} catch (error) {
  console.error(`The gate could not finish, which counts as ask: ${error.message}`);
  process.exitCode = 1;
}
