#!/usr/bin/env node
// Lists the upstream main commits that touch the given files since the last
// stable release this repository has merged, with each one's age and the first
// stable release that holds it (.infinitary/rules/upstream-sync.md, "Conflicts").
//
//   node scripts/encephalon/upstream-fix.mjs <paths...>
//
// It reads the public `upstream` remote only: it fetches its main and tags into
// its own refs and never pushes. Run it before fixing code this project shares
// with upstream; a commit it lists is the fix, so wait for its release or
// cherry-pick it once it is old enough, instead of writing the same fix here.

import { spawnSync } from "node:child_process";
import { STABLE_TAG } from "./gate/rules.mjs";

const REFS = "refs/upstream-fix";
const DAY_MS = 24 * 60 * 60 * 1000;

function git(args, { allowFail = false } = {}) {
  const ran = spawnSync("git", ["-c", "core.quotePath=false", ...args], { encoding: "utf8", maxBuffer: 2 ** 28 });
  if (ran.error) throw ran.error;
  if (ran.status !== 0 && !allowFail) throw new Error(`git ${args.slice(0, 2).join(" ")} failed: ${ran.stderr.trim()}`);
  return ran.status === 0 ? ran.stdout : null;
}

/** Sorts stable tag names (vX.Y.Z) by version number, oldest first. */
const byVersion = (a, b) => {
  const pa = a.slice(1).split(".").map(Number);
  const pb = b.slice(1).split(".").map(Number);
  for (let i = 0; i < 3; i++) if (pa[i] !== pb[i]) return pa[i] - pb[i];
  return 0;
};

function fetchUpstream() {
  if (git(["remote", "get-url", "upstream"], { allowFail: true }) === null)
    throw new Error("No remote named upstream. Add it as step 1 of 'Find the release' in .infinitary/rules/upstream-sync.md says, then run this again.");
  git(["fetch", "--quiet", "--no-tags", "--no-recurse-submodules", "--force", "upstream", `+refs/heads/main:${REFS}/main`, `+refs/tags/*:${REFS}/tags/*`]);
}

/** Stable release names (vX.Y.Z) upstream has tagged, optionally only those holding a commit. */
function stableTags(containing = null) {
  const args = ["for-each-ref", "--format=%(refname)", `${REFS}/tags/`];
  if (containing) args.push(`--contains=${containing}`);
  return git(args, { allowFail: true })
    .split("\n")
    .filter(Boolean)
    .map((ref) => ref.slice(`${REFS}/tags/`.length))
    .filter((name) => STABLE_TAG.test(name));
}

/** The newest stable release that this repository's main already holds. */
function lastMergedTag(tags, main) {
  const merged = tags.filter((tag) => git(["merge-base", "--is-ancestor", `${REFS}/tags/${tag}`, main], { allowFail: true }) !== null);
  return merged.sort(byVersion).at(-1) ?? null;
}

function firstStableTag(sha) {
  return stableTags(sha).sort(byVersion)[0] ?? null;
}

function main() {
  const paths = process.argv.slice(2);
  if (paths.length === 0) throw new Error("Usage: node scripts/encephalon/upstream-fix.mjs <paths...>");

  fetchUpstream();
  const upstreamMain = `${REFS}/main`;
  const tags = stableTags();
  const mainRef = git(["rev-parse", "--verify", "--quiet", "origin/main"], { allowFail: true }) ? "origin/main" : "HEAD";
  const last = lastMergedTag(tags, mainRef);
  const range = last ? `${REFS}/tags/${last}..${upstreamMain}` : upstreamMain;

  const log = git(["log", "--format=%H%x09%cI%x09%s", range, "--", ...paths], { allowFail: true }) ?? "";
  const now = Date.now();
  const rows = log.split("\n").filter(Boolean).map((line) => {
    const [sha, committed, subject] = line.split("\t");
    return {
      sha,
      age: (now - Date.parse(committed)) / DAY_MS,
      tag: firstStableTag(sha),
      subject,
    };
  });

  process.stdout.write(`Last merged stable release: ${last ?? "none"}; upstream main compared from there.\n`);
  if (rows.length === 0) {
    process.stdout.write("No upstream main commits touch these paths since then.\n");
    return;
  }
  for (const row of rows) {
    const released = row.tag ? `first in ${row.tag}` : "in no stable release yet";
    process.stdout.write(`${row.sha.slice(0, 10)}  ${row.age.toFixed(1).padStart(6)} days  ${released}  ${row.subject}\n`);
  }
}

try {
  main();
} catch (error) {
  process.stderr.write(`${error.message}\n`);
  process.exitCode = 1;
}
