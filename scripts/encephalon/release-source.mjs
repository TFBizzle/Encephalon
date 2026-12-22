#!/usr/bin/env node
// What a requested Windows or Linux build takes from the release tag it is
// asked to build (docs/encephalon/3-infrastructure.md, "Releasing to the feed").
// windows.yml and linux-packages.yml run it from their own commit's
// .release-tooling checkout, since the tag's tree may predate it.
//
//   release-source.mjs resolve         the version to build; fails when a typed one names another than the tag's
//   release-source.mjs paths <workflow> <job...>
//                                      fails when the checked-out tree lacks a file the jobs' steps run
//   release-source.mjs names <version> <file...>
//                                      fails when a built file's name does not carry the version
//
// `resolve` reads REF, RELEASE_VERSION and PACKAGE_VERSION from the environment
// and the package.json of the working folder.

import { existsSync, readFileSync } from "node:fs";
import { basename, join } from "node:path";
import { pathToFileURL } from "node:url";

// A stable's tag is encephalon-v<version>; an alpha's carries alpha after the app's name.
const TAG = /^(?:refs\/tags\/)?encephalon-(?:alpha-)?v(\d+\.\d+\.\d+(?:-[0-9A-Za-z.]+)?)$/;

export function tagVersion(ref) {
  return TAG.exec(ref ?? "")?.[1] ?? "";
}

/**
 * The version a build carries: the one in the release tag it is built from;
 * else the version asked for; else package.json's. A typed version that names
 * another than the tag's fails, since the files would carry a version no
 * release has.
 */
export function resolveVersion({ ref = "", releaseVersion = "", packageVersion = "", packageJsonVersion = "" }) {
  const fromTag = tagVersion(ref);
  const asked = releaseVersion || packageVersion;
  if (fromTag && asked && asked !== fromTag) {
    throw new Error(
      `The build was asked for version ${asked}, but the tag ${ref} is version ${fromTag}. Leave the version out: a build from a release tag takes the tag's version.`,
    );
  }
  return fromTag || asked || packageJsonVersion;
}

const escape = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Whether a file's name carries the version as a whole: 0.1.3 is not in 0.1.30 or 0.1.3-alpha.1. */
export function nameCarries(name, version) {
  const found = new RegExp(`(?<![0-9.])${escape(version)}(?![0-9]|\\.[0-9]|-(?:alpha|beta|rc)\\b)`);
  return found.test(basename(name));
}

export function checkNames(version, files) {
  if (files.length === 0) throw new Error(`The build produced no file to check for version ${version}.`);
  const wrong = files.filter((file) => !nameCarries(file, version));
  if (wrong.length > 0) {
    throw new Error(
      `Built ${wrong.map((file) => basename(file)).join(", ")}, whose name does not carry version ${version}. The build ran with another version than the one asked for; build again from the tag with no version typed.`,
    );
  }
}

// A repository file a step names: under one of the folders the builds run
// from, or a builder config in the root. A path through the workflow's own
// tooling checkout belongs to the workflow's commit, not the tag.
const REPO_FILE =
  /(?<![\w./$-])((?:scripts|tests|src|packaging|tailscale-helper)\/[\w./-]+\.(?:ts|mjs|js|sh|ps1|json|yml|mod)|electron-builder[\w.-]*\.yml)(?![\w/-])/g;

/** The repository files the `run:` steps of one job of a workflow name, comments left out. */
export function filesRunBy(workflowText, job) {
  const lines = workflowText.split("\n");
  const start = lines.findIndex((line) => line === `  ${job}:`);
  if (start < 0) throw new Error(`The workflow has no job ${job}.`);
  let end = lines.length;
  for (let index = start + 1; index < lines.length; index++) {
    if (/^ {2}[\w-]+:\s*$/.test(lines[index]) || /^\S/.test(lines[index])) {
      end = index;
      break;
    }
  }
  const named = new Set();
  let block = -1; // the indent a `run: |` block's lines exceed; -1 outside one
  for (const line of lines.slice(start + 1, end)) {
    const indent = line.length - line.trimStart().length;
    if (block >= 0 && (line.trim() === "" || indent > block)) {
      if (!/^\s*#/.test(line)) scan(line);
      continue;
    }
    block = -1;
    const run = /^(\s*)(?:- )?run:\s*(.*)$/.exec(line);
    if (!run) continue;
    if (/^(?:&[\w-]+\s+)?[|>][+-]?$/.test(run[2])) block = run[1].length + (line.includes("- run:") ? 2 : 0);
    else scan(run[2]);
  }
  function scan(text) {
    for (const match of text.matchAll(REPO_FILE)) {
      if (!match[1].startsWith("packaging/generated/")) named.add(match[1]);
    }
  }
  return [...named];
}

export function checkPaths(workflowText, jobs, exists, ref) {
  const missing = [...new Set(jobs.flatMap((job) => filesRunBy(workflowText, job)))].filter((file) => !exists(file));
  if (missing.length > 0) {
    throw new Error(
      `${ref || "The checked-out source"} lacks ${missing.join(", ")}, which the build runs. The workflow is newer than that source: build a source that holds them, or an earlier workflow.`,
    );
  }
}

/** What the command prints for its arguments and environment; a failure throws. */
export function main(argv, env, folder = ".") {
  const [command, ...rest] = argv;
  if (command === "resolve") {
    const packageJsonVersion = JSON.parse(readFileSync(join(folder, "package.json"), "utf8")).version;
    return `${resolveVersion({
      ref: env.REF,
      releaseVersion: env.RELEASE_VERSION,
      packageVersion: env.PACKAGE_VERSION,
      packageJsonVersion,
    })}\n`;
  }
  if (command === "paths") {
    const [workflow, ...jobs] = rest;
    checkPaths(readFileSync(workflow, "utf8"), jobs, (file) => existsSync(join(folder, file)), env.REF);
    return "";
  }
  if (command === "names") {
    const [version, ...files] = rest;
    // A pattern that matched nothing reaches here as itself, so only built files count.
    checkNames(
      version,
      files.filter((file) => existsSync(file)),
    );
    return "";
  }
  throw new Error("Usage: release-source.mjs resolve | paths <workflow> <job...> | names <version> <file...>");
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  try {
    process.stdout.write(main(process.argv.slice(2), process.env));
  } catch (error) {
    console.error(`::error title=Release source::${error.message}`);
    console.error(error.message);
    process.exit(1);
  }
}
