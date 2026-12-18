#!/usr/bin/env node
// Encephalon's release for Linux, Mac and Windows, from the Mac mini that
// signs and hosts the feed (docs/encephalon/3-infrastructure.md, "Releasing
// to the feed"). Kun's release.yml stays off: it signs on GitHub and waits on
// runner labels nobody serves here.
//
// The script holds no GitHub credential. The GitHub steps (tag, the Windows
// and Linux workflow runs, the downloads, deleting the runs' artifacts) are
// done by the crew with the app's own GitHub tools, and the script takes the
// downloaded files.
//
//   encephalon-release.mjs [plan]       the next version and main's head to tag; changes nothing
//   encephalon-release.mjs take-downloads --version V --commit C
//       --windows <folder> --linux-x64 <folder> --linux-arm64 <folder>
//                                       checks the tag and the numbering, checks each folder against its
//                                       SHA256SUMS and keeps copies; the artifacts may be deleted after it
//   encephalon-release.mjs release --version V [--go]
//                                       says what it would do, or with --go (the captain's go) does it;
//                                       run again after a stop to carry on from the last step finished
//
// A release: numbers the next patch above the newest encephalon-v tag (never
// below 0.1.31), which the crew tags at main's head; clones that tag; builds,
// signs and notarizes the Mac app on this Mac under Secrets (the captain
// approves the key each time) and packs its zip and disk image; writes the
// feed files with scripts/release-feeds.ts, stable channel only; places the
// version's files and their .sha256 sidecars, reads each back through the
// feed's address and only then switches the feed files, keeping the newest 6
// versions (scripts/encephalon-feed-publish.mjs holds that order).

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

/**
 * The receipt in an `infinitary-secrets-axi` answer, as the command prints it
 * (a `receipt:` block of `request:`, `state:` and `exitCode:` lines, or JSON),
 * or null when the answer holds none, as for an id the task never used.
 */
export function parseReceipt(reading) {
  const field = (name) => {
    const match = new RegExp(`^[ \\t]*"?${name}"?[ \\t]*:[ \\t]*"?([^"\\n,}]+?)"?[ \\t]*,?$`, "m").exec(reading);
    return match?.[1];
  };
  const request = field("request");
  const state = field("state");
  if (!/^\s*(?:\{|receipt\b|"receipt")/m.test(reading) || !request || !state) return null;
  const exit = field("exitCode");
  return { request, state, ...(exit === undefined ? {} : { exitCode: Number(exit) }) };
}

/**
 * What a receipt means for the Mac step: "wait" while the use is waiting or
 * executing, "done" once it completed with exit 0, otherwise "failed" (denied,
 * cancelled, expired, invalidated, unavailable, unknown, or a nonzero exit).
 */
export function receiptOutcome(receipt) {
  if (receipt === null) return "failed";
  if (receipt.state === "waiting" || receipt.state === "executing") return "wait";
  if (receipt.state === "completed") return receipt.exitCode === 0 ? "done" : "failed";
  return "failed";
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

/**
 * Asks for the release key through Secrets and waits for the run it starts.
 * Secrets answers a use's own receipt by its request, and an intent that
 * ended answers that ended receipt again, so every ask after an ended use is a
 * new intent; a use still waiting or running is waited on, never asked twice.
 * `secrets(args)` answers the command's printed output. It resolves once the
 * run completed with exit 0 and throws on every other end.
 */
export async function signWithKey({
  secrets,
  earlier,
  save,
  intent,
  reason,
  program,
  again,
  pause = (ms) => new Promise((done) => setTimeout(done, ms)),
  log = console.log,
}) {
  let sign = earlier ?? { attempt: 1 };
  if (sign.request) {
    const last = parseReceipt(secrets(["status", sign.request]));
    if (last === null || last.state === "unknown") {
      throw new Error(
        `cannot tell how the earlier signing request ${sign.request} ended; read the app's Secrets history, and run ${again} again once the app is signed or the request is known to have ended`,
      );
    }
    if (receiptOutcome(last) !== "wait") sign = { attempt: sign.attempt + 1 };
  }
  if (!sign.request) {
    const receipt = parseReceipt(
      secrets([
        "inject",
        "--env",
        JSON.stringify({ ENCEPHALON_RELEASE_KEYCHAIN_PASSWORD: KEYCHAIN_SECRET }),
        "--reason",
        reason,
        "--id",
        intent(sign.attempt),
        "--",
        ...program,
      ]),
    );
    if (receipt === null) throw new Error("Secrets answered the signing request with no receipt");
    sign = { ...sign, request: receipt.request };
  }
  save(sign);
  log("Waiting for your approval of the key in the app.");
  let receipt = parseReceipt(secrets(["status", sign.request]));
  while (receiptOutcome(receipt) === "wait") {
    await pause(30_000);
    receipt = parseReceipt(secrets(["status", sign.request]));
  }
  if (receiptOutcome(receipt) !== "done") {
    throw new Error(
      `the Mac release ended ${receipt?.state ?? "with no receipt"}${receipt?.exitCode === undefined ? "" : ` (exit ${receipt.exitCode})`}; run ${again} again to ask again`,
    );
  }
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

/** `name -> sha` of each tag a `git ls-remote --tags` reading lists, a peeled commit taking an annotated tag's place. */
export function parseTags(reading) {
  const tags = new Map();
  for (const line of reading.split("\n")) {
    const match = /^([0-9a-f]{40})\s+refs\/tags\/(.+?)(\^\{\})?$/.exec(line.trim());
    if (match && (match[3] || !tags.has(match[2]))) tags.set(match[2], match[1]);
  }
  return tags;
}

/**
 * Whether `version` is the number the plan gives this release (the next patch
 * above the newest other encephalon-v tag, never below 0.1.31) and its tag
 * sits on `commit`. Throws on anything else.
 */
export function checkNumbering(tags, version, commit) {
  const tag = `encephalon-v${version}`;
  const expected = nextVersion([...tags.keys()].filter((name) => name !== tag));
  if (expected !== version) throw new Error(`the next version is ${expected}, not ${version}`);
  if (tags.get(tag) !== commit) throw new Error(`${tag} is ${tags.get(tag) ?? "not tagged"}, not ${commit}`);
}

function option(args, name) {
  const at = args.indexOf(`--${name}`);
  const value = at >= 0 ? args[at + 1] : undefined;
  if (at >= 0 && (value === undefined || value.startsWith("--"))) throw new Error(`--${name} needs a value`);
  return value;
}

async function main() {
  if (process.platform !== "darwin") throw new Error("a release runs on the Mac mini that signs");
  const [command = "plan", ...args] = process.argv.slice(2);
  const source = JSON.parse(readFileSync(join(root, "packaging/release-source.json"), "utf8"));
  if (new URL(source.downloadBase).hostname.endsWith(".invalid")) {
    throw new Error("packaging/release-source.json names no update feed yet");
  }
  const feedRoot = process.env.ENCEPHALON_UPDATE_FEED_ROOT || DEFAULT_ROOT;
  // The release's own repository, unless a check points it at a stand-in.
  const remote = process.env.ENCEPHALON_RELEASE_REMOTE || `https://github.com/${source.repository}.git`;
  const tags = parseTags(out("git", ["ls-remote", "--tags", remote, "refs/tags/encephalon-v*"]));
  if (command === "plan") {
    const head = out("git", ["ls-remote", remote, "refs/heads/main"]).split(/\s/)[0];
    if (!head) throw new Error("main has no head on the remote");
    const version = nextVersion([...tags.keys()]);
    console.log(`version: ${version}\ncommit: ${head}\ntag: encephalon-v${version}`);
    return;
  }
  const version = option(args, "version");
  if (!/^\d+\.\d+\.\d+$/.test(version ?? "")) throw new Error("give --version as 1.2.3");
  const tag = `encephalon-v${version}`;
  const work = join(homedir(), ".encephalon", "release-work", version);
  const statePath = join(work, "state.json");
  const checkout = join(work, "checkout");
  const windows = join(work, "windows");
  const linuxX64 = join(work, "linux-x64");
  const linuxArm = join(work, "linux-arm64");

  if (command === "take-downloads") {
    const commit = option(args, "commit");
    if (!/^[0-9a-f]{40}$/.test(commit ?? "")) throw new Error("give --commit as the tagged commit's full id");
    checkNumbering(tags, version, commit);
    if (existsSync(statePath)) throw new Error(`a release of ${version} was started here already: run release --version ${version}`);
    const given = {
      windows: [option(args, "windows"), windows, [`Encephalon-${version}-windows-x64-setup.exe`, `Encephalon-${version}-windows-x64.zip`]],
      "linux-x64": [option(args, "linux-x64"), linuxX64, []],
      "linux-arm64": [option(args, "linux-arm64"), linuxArm, []],
    };
    for (const [name, [from, , required]] of Object.entries(given)) {
      if (!from) throw new Error(`give --${name} as the folder its artifact was unpacked into`);
      await checkSums(resolve(from), readFileSync(join(resolve(from), "SHA256SUMS"), "utf8"), required);
      console.log(`${name}: every file matches its SHA256SUMS`);
    }
    mkdirSync(work, { recursive: true });
    for (const [from, to] of Object.values(given)) cpSync(resolve(from), to, { recursive: true });
    writeFileSync(statePath, JSON.stringify({ done: ["take the downloads"], commit }, null, 2));
    console.log("The downloads are kept and checked; their GitHub artifacts may be deleted now.");
    return;
  }
  if (command !== "release") throw new Error("use plan, take-downloads or release");
  if (!existsSync(statePath)) throw new Error(`run take-downloads for ${version} first`);
  const state = JSON.parse(readFileSync(statePath, "utf8"));
  const commit = state.commit;
  checkNumbering(tags, version, commit);
  if (!args.includes("--go")) {
    console.log(`Would release Encephalon ${version} from ${commit} as ${tag}, for Linux, Mac and Windows, to ${feedRoot}.`);
    console.log("Nothing changed. Run again with --go to release.");
    return;
  }
  const stage = stageRunner(work, state);
  const mac = join(work, "mac");
  const feedsNext = join(work, "feeds-next");
  const linuxOut = join(work, "linux-release");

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
    await signWithKey({
      secrets: (args) => out("infinitary-secrets-axi", args, { allowFailure: true, cwd: checkout }),
      earlier: state.sign,
      save: (sign) => {
        state.sign = sign;
        writeFileSync(statePath, JSON.stringify(state, null, 2));
      },
      intent: (attempt) => `encephalon-release-${version}-${attempt}`,
      reason: `Sign and notarize Encephalon ${version}`,
      program: ["node", "scripts/encephalon-release-mac.mjs", "release", version, "--source", checkout],
      again: `release --version ${version} --go`,
    });
    if (!finished()) throw new Error("the Mac release ended well but its app is not signed, notarized and stapled");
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
