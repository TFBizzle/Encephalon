#!/usr/bin/env node
// Encephalon's release for Linux, Mac and Windows, from the Mac mini that
// signs and hosts the feed (docs/encephalon/3-infrastructure.md, "Releasing
// to the feed"). Kun's release.yml stays off: it signs on GitHub and waits on
// runner labels nobody serves here.
//
//   encephalon-release.mjs              says what a release would do; changes nothing
//   encephalon-release.mjs --go         runs one, with the captain's go
//   encephalon-release.mjs --go --resume <version>
//                                       carries on a release that stopped, from the last step it finished
//
// In order, a release: numbers the next patch above the newest encephalon-v
// tag (never below 0.1.31) and tags main's head; builds the Windows installer
// and zip and the Linux packages on GitHub's hosted machines at that tag and
// checks each download against its SHA256SUMS; deletes those runs' artifacts;
// builds, signs and notarizes the Mac app on this Mac under Secrets (the
// captain approves the key each time) and packs its zip and disk image; writes
// the feed files with scripts/release-feeds.ts, stable channel only; places
// the version's files and their .sha256 sidecars, reads each back through the
// feed's address and only then switches the feed files, keeping the newest 6
// versions (scripts/encephalon-feed-publish.mjs holds that order).
//
// GitHub is reached with GITHUB_TOKEN (or GH_TOKEN), or the token `gh auth
// token` prints; it needs to start workflows, read and delete their artifacts
// and push a tag.

import { spawnSync } from "node:child_process";
import {
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { folderIo, nextVersion, publishVersion, sha256File } from "./encephalon-feed-publish.mjs";
import { DEFAULT_ROOT } from "./encephalon-update-feed-server.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const KEYCHAIN_SECRET = "encephalon-release-keychain-password";
const WINDOWS_WORKFLOW = "windows.yml";
const LINUX_WORKFLOW = "linux-packages.yml";

/**
 * The files an artifact's SHA256SUMS lists, checked against the folder, which
 * must hold every one of `required` among them. Throws on the first mismatch.
 */
export async function checkSums(folder, sumsText, required = []) {
  const listed = new Map();
  for (const line of sumsText.split("\n")) {
    if (line.trim() === "") continue;
    const match = /^([0-9a-f]{64}) [ *](.+)$/.exec(line);
    if (!match) throw new Error(`SHA256SUMS has a line this cannot read: ${line}`);
    listed.set(match[2], match[1]);
  }
  for (const name of required) {
    if (!listed.has(name)) throw new Error(`SHA256SUMS does not list ${name}`);
  }
  for (const [name, expected] of listed) {
    const actual = await sha256File(join(folder, name));
    if (actual !== expected) throw new Error(`${name} is ${actual}, not the ${expected} SHA256SUMS lists`);
  }
  return [...listed.keys()];
}

/** The exit status a Secrets `status` reading reports, or null while the run has none yet. */
export function parseSecretsExit(reading) {
  const match = /\bexit[_ ]?(?:status|code)?\W{0,4}(-?\d+)\b/i.exec(reading);
  return match ? Number(match[1]) : null;
}

function run(command, args, options = {}) {
  const result = spawnSync(command, args, { encoding: "utf8", maxBuffer: 1 << 28, ...options });
  if (result.error) throw result.error;
  if (result.status !== 0 && !options.allowFailure) {
    throw new Error(`${command} ${args[0] ?? ""} failed (exit ${result.status}): ${(result.stderr || result.stdout || "").trim()}`);
  }
  return result;
}

const out = (command, args, options) => run(command, args, options).stdout.trim();

function githubToken() {
  const token = process.env.GITHUB_TOKEN || process.env.GH_TOKEN;
  if (token) return token;
  const viaGh = spawnSync("gh", ["auth", "token"], { encoding: "utf8" });
  if (viaGh.status === 0 && viaGh.stdout.trim()) return viaGh.stdout.trim();
  throw new Error("set GITHUB_TOKEN (a token that can start workflows, delete artifacts and push a tag) or sign in with gh");
}

function github(repository) {
  const token = githubToken();
  const call = async (method, path, body, { raw = false } = {}) => {
    const response = await fetch(`https://api.github.com/repos/${repository}${path}`, {
      method,
      headers: {
        authorization: `Bearer ${token}`,
        accept: "application/vnd.github+json",
        "x-github-api-version": "2022-11-28",
        ...(body ? { "content-type": "application/json" } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (!response.ok) throw new Error(`${method} ${path} answered ${response.status}: ${(await response.text()).slice(0, 300)}`);
    if (raw) return response;
    const text = await response.text();
    return text ? JSON.parse(text) : null;
  };
  return {
    /** Starts a workflow at `ref` and answers its run's number. */
    async dispatch(workflow, ref, inputs) {
      const started = Date.now();
      const answer = await call("POST", `/actions/workflows/${workflow}/dispatches`, {
        ref,
        inputs,
        return_run_details: true,
      });
      if (answer?.workflow_run_id) return answer.workflow_run_id;
      for (let attempt = 0; attempt < 30; attempt += 1) {
        await new Promise((done) => setTimeout(done, 10_000));
        const { workflow_runs: runs } = await call("GET", `/actions/workflows/${workflow}/runs?event=workflow_dispatch&per_page=10`);
        const found = runs.find((candidate) => Date.parse(candidate.created_at) >= started - 60_000 && candidate.head_branch === ref);
        if (found) return found.id;
      }
      throw new Error(`no run of ${workflow} appeared at ${ref}`);
    },
    async finished(runId, log) {
      for (;;) {
        const current = await call("GET", `/actions/runs/${runId}`);
        if (current.status === "completed") {
          if (current.conclusion !== "success") throw new Error(`run ${runId} ended ${current.conclusion}: ${current.html_url}`);
          return;
        }
        log(`run ${runId} is ${current.status}`);
        await new Promise((done) => setTimeout(done, 60_000));
      }
    },
    async artifacts(runId) {
      return (await call("GET", `/actions/runs/${runId}/artifacts?per_page=100`)).artifacts;
    },
    async download(artifactId, zip) {
      const response = await call("GET", `/actions/artifacts/${artifactId}/zip`, undefined, { raw: true });
      writeFileSync(zip, Buffer.from(await response.arrayBuffer()));
    },
    async deleteArtifact(artifactId) {
      await call("DELETE", `/actions/artifacts/${artifactId}`);
    },
  };
}

function unzip(zip, into) {
  mkdirSync(into, { recursive: true });
  run("/usr/bin/ditto", ["-x", "-k", zip, into]);
}

/** One run's named artifact, downloaded into `into`, unpacked, and deleted from GitHub after the files are here. */
async function fetchArtifact(api, runId, name, into, work, log) {
  const found = (await api.artifacts(runId)).find((artifact) => artifact.name === name);
  if (!found) throw new Error(`run ${runId} holds no artifact ${name}`);
  const zip = join(work, `${name}.zip`);
  await api.download(found.id, zip);
  unzip(zip, into);
  rmSync(zip, { force: true });
  return found.id;
}

function stageRunner(work, state) {
  const file = join(work, "state.json");
  return async (name, step) => {
    if (state.done.includes(name)) return;
    console.log(`\n== ${name}`);
    await step();
    state.done.push(name);
    writeFileSync(file, JSON.stringify(state, null, 2));
  };
}

async function main() {
  if (process.platform !== "darwin") throw new Error("a release runs on the Mac mini that signs");
  const args = process.argv.slice(2);
  const go = args.includes("--go");
  const resumeAt = args.indexOf("--resume");
  const source = JSON.parse(readFileSync(join(root, "packaging/release-source.json"), "utf8"));
  const repository = source.repository;
  if (new URL(source.downloadBase).hostname.endsWith(".invalid")) {
    throw new Error("packaging/release-source.json names no update feed yet");
  }
  const feedRoot = process.env.ENCEPHALON_UPDATE_FEED_ROOT || DEFAULT_ROOT;
  const remote = `https://github.com/${repository}.git`;
  const heads = out("git", ["ls-remote", remote, "refs/heads/main"]).split(/\s/)[0];
  if (!heads) throw new Error("main has no head on the remote");
  const tags = out("git", ["ls-remote", "--tags", remote, "refs/tags/encephalon-v*"])
    .split("\n")
    .map((line) => line.split(/\s+/)[1] ?? "");
  const version = resumeAt >= 0 ? args[resumeAt + 1] : nextVersion(tags);
  if (!/^\d+\.\d+\.\d+$/.test(version ?? "")) throw new Error("give --resume the version as 1.2.3");
  const tag = `encephalon-v${version}`;
  if (!go) {
    console.log(`Would release Encephalon ${version} from main's head ${heads} as ${tag}, for Linux, Mac and Windows, to ${feedRoot}.`);
    console.log("Nothing changed. Run again with --go to release.");
    return;
  }

  const api = github(repository);
  const work = join(homedir(), ".encephalon", "release-work", version);
  mkdirSync(work, { recursive: true });
  const statePath = join(work, "state.json");
  const state = existsSync(statePath) ? JSON.parse(readFileSync(statePath, "utf8")) : { done: [], commit: heads };
  const stage = stageRunner(work, state);
  const commit = state.commit;
  const checkout = join(work, "checkout");
  const windows = join(work, "windows");
  const linuxX64 = join(work, "linux-x64");
  const linuxArm = join(work, "linux-arm64");
  const mac = join(work, "mac");
  const feedsNext = join(work, "feeds-next");
  const linuxOut = join(work, "linux-release");

  await stage("tag main's head", async () => {
    if (resumeAt < 0 && tags.some((existing) => existing.endsWith(tag))) throw new Error(`${tag} exists already`);
    if (!tags.some((existing) => existing.endsWith(tag))) {
      out("git", ["-C", root, "fetch", remote, "refs/heads/main"]);
      out("git", ["-C", root, "tag", tag, commit]);
      out("git", ["-C", root, "push", remote, `refs/tags/${tag}`]);
    }
  });

  await stage("start the Windows and Linux builds", async () => {
    state.windowsRun = await api.dispatch(WINDOWS_WORKFLOW, tag, { package_version: version, clean_check: "false" });
    state.linuxRun = await api.dispatch(LINUX_WORKFLOW, tag, { ref: tag, package_version: version });
    console.log(`Windows run ${state.windowsRun}, Linux run ${state.linuxRun}`);
  });

  await stage("fetch the Windows installer and zip", async () => {
    await api.finished(state.windowsRun, console.log);
    const id = await fetchArtifact(api, state.windowsRun, "windows-installer", windows, work, console.log);
    const names = [`Encephalon-${version}-windows-x64-setup.exe`, `Encephalon-${version}-windows-x64.zip`];
    await checkSums(windows, readFileSync(join(windows, "SHA256SUMS"), "utf8"), names);
    await api.deleteArtifact(id);
  });

  await stage("fetch the Linux packages", async () => {
    await api.finished(state.linuxRun, console.log);
    const ids = [];
    for (const [name, folder] of [["linux-packages", linuxX64], ["linux-packages-arm64", linuxArm]]) {
      ids.push(await fetchArtifact(api, state.linuxRun, name, folder, work, console.log));
      await checkSums(folder, readFileSync(join(folder, "SHA256SUMS"), "utf8"));
    }
    for (const id of ids) await api.deleteArtifact(id);
  });

  await stage("clone the tag", async () => {
    rmSync(checkout, { recursive: true, force: true });
    out("git", ["clone", "--no-hardlinks", remote, checkout]);
    out("git", ["-C", checkout, "checkout", "--detach", tag]);
    if (out("git", ["-C", checkout, "rev-parse", "HEAD"]) !== commit) throw new Error(`${tag} is not ${commit}`);
    run("pnpm", ["install", "--frozen-lockfile"], { cwd: checkout, stdio: "inherit" });
  });

  const app = join(checkout, "dist", "mac-universal", "Encephalon.app");
  const finished = () =>
    existsSync(app) &&
    run("/usr/bin/xcrun", ["stapler", "validate", app], { allowFailure: true }).status === 0 &&
    run("/usr/sbin/spctl", ["--assess", "--type", "execute", app], { allowFailure: true }).status === 0;

  await stage("build, sign and notarize the Mac app", async () => {
    if (finished()) return;
    const id = `encephalon-release-${version}`;
    out(
      "infinitary-secrets-axi",
      [
        "inject",
        "--env",
        JSON.stringify({ ENCEPHALON_RELEASE_KEYCHAIN_PASSWORD: KEYCHAIN_SECRET }),
        "--reason",
        `Sign and notarize Encephalon ${version}`,
        "--id",
        id,
        "--",
        "node",
        "scripts/encephalon-release-mac.mjs",
        "release",
        version,
        "--source",
        checkout,
      ],
      { cwd: checkout },
    );
    console.log("Waiting for your approval of the key in the app.");
    let exit = null;
    while (exit === null) {
      await new Promise((done) => setTimeout(done, 30_000));
      exit = parseSecretsExit(out("infinitary-secrets-axi", ["status", id], { allowFailure: true }));
    }
    if (exit !== 0 || !finished()) throw new Error(`the Mac release ended ${exit}, or its app is not signed, notarized and stapled`);
  });

  const zipName = `Encephalon-${version}-universal.zip`;
  const dmgName = `Encephalon-${version}-mac-universal.dmg`;
  await stage("pack the Mac zip and disk image", async () => {
    rmSync(mac, { recursive: true, force: true });
    mkdirSync(mac, { recursive: true });
    run("/usr/bin/ditto", ["-c", "-k", "--sequesterRsrc", "--keepParent", app, join(mac, zipName)]);
    run("scripts/build-mac-dmg.sh", [app, version, join(mac, "dmg")], { cwd: checkout, stdio: "inherit" });
    const dmgs = readdirSync(join(mac, "dmg")).filter((name) => name.endsWith(".dmg"));
    if (dmgs.length !== 1) throw new Error(`the disk image build gave ${dmgs.length} disk images`);
    renameSync(join(mac, "dmg", dmgs[0]), join(mac, dmgName));
  });

  await stage("write the feed files", async () => {
    rmSync(linuxOut, { recursive: true, force: true });
    run("node", ["scripts/linux-recipes.ts", "release", "--version", version, "--packages", linuxX64, "--packages", linuxArm, "--out", linuxOut], { cwd: checkout });
    rmSync(feedsNext, { recursive: true, force: true });
    if (existsSync(join(feedRoot, "feeds"))) cpSync(join(feedRoot, "feeds"), feedsNext, { recursive: true });
    else mkdirSync(feedsNext, { recursive: true });
    const summary = out(
      "node",
      [
        "scripts/release-feeds.ts",
        "--directory", feedsNext,
        "--version", version,
        "--channel", "stable",
        "--source-commit", commit,
        "--zip", join(mac, zipName),
        "--dmg", join(mac, dmgName),
        "--linux", join(linuxOut, "manifest.json"),
        "--windows", join(windows, `Encephalon-${version}-windows-x64-setup.exe`),
        "--windows-zip", join(windows, `Encephalon-${version}-windows-x64.zip`),
      ],
      { cwd: checkout },
    );
    state.feedFiles = JSON.parse(summary.split("\n").at(-1)).files;
  });

  await stage("place, read back and switch the feed", async () => {
    const assets = readFileSync(join(linuxOut, "assets.txt"), "utf8").split("\n").filter(Boolean);
    const files = [
      { path: join(mac, zipName), name: zipName },
      { path: join(mac, dmgName), name: dmgName },
      ...[`Encephalon-${version}-windows-x64-setup.exe`, `Encephalon-${version}-windows-x64.zip`].map((name) => ({ path: join(windows, name), name })),
      ...assets.map((name) => ({ path: join(linuxOut, name), name })),
    ];
    const feedFiles = Object.fromEntries(state.feedFiles.map((name) => [name, readFileSync(join(feedsNext, name), "utf8")]));
    await publishVersion({ version, files, feedFiles, baseUrl: source.downloadBase, io: folderIo(feedRoot), log: console.log });
  });

  rmSync(work, { recursive: true, force: true });
  console.log(`\nRELEASED Encephalon ${version}: ${source.releasePage}`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  });
}
