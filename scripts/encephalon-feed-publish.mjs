// How an Encephalon release reaches the update feed folder
// (docs/encephalon/3-infrastructure.md, "Releasing to the feed").
//
// The order is the rule: a version's files and their .sha256 sidecars are
// placed first, each is read back through the feed's own address and must give
// the digest it was placed with, and only then do the feed files change. An
// installed copy reads the feed files, so a feed that names a version before
// every file of it can be downloaded whole would offer an update that fails.
//
// This file imports nothing from the checkout, so a test can run it as it is.

import { createHash } from "node:crypto";
import {
  copyFileSync,
  createReadStream,
  existsSync,
  mkdirSync,
  readdirSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";

/** The first version this release path ever numbers: 0.1.31 is the first build carrying the feed's address. */
export const FIRST_VERSION = "0.1.31";
/** How many versions' folders the feed keeps. */
export const KEEP_VERSIONS = 6;

const STABLE = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;

/** @param {string} version X.Y.Z @returns {[number, number, number]} */
function parts(version) {
  const match = STABLE.exec(version);
  if (!match) throw new Error(`${version} is not a version like 1.2.3`);
  return [Number(match[1]), Number(match[2]), Number(match[3])];
}

/** @returns {number} negative when a is older than b */
export function compareVersions(a, b) {
  const x = parts(a);
  const y = parts(b);
  for (let i = 0; i < 3; i += 1) if (x[i] !== y[i]) return x[i] - y[i];
  return 0;
}

/**
 * The next version above the newest `encephalon-vX.Y.Z` tag, never below
 * FIRST_VERSION. Other tags (Kun's bare `vX.Y.Z`, alphas) are no input.
 *
 * @param {string[]} tags
 */
export function nextVersion(tags) {
  const versions = tags
    .map((tag) => /^(?:refs\/tags\/)?encephalon-v(\d+\.\d+\.\d+)$/.exec(tag.trim())?.[1])
    .filter((version) => version !== undefined && STABLE.test(version));
  let next = FIRST_VERSION;
  for (const version of versions) {
    const [major, minor, patch] = parts(version);
    const above = `${major}.${minor}.${patch + 1}`;
    if (compareVersions(above, next) > 0) next = above;
  }
  return next;
}

export async function sha256File(path) {
  const hash = createHash("sha256");
  for await (const bytes of createReadStream(path)) hash.update(bytes);
  return hash.digest("hex");
}

/** A sidecar's text: the digest and the name, as `sha256sum` writes and checks it. */
export const sidecarText = (sha256, name) => `${sha256}  ${name}\n`;

/** The digest of what `url` serves; anything but a 200 is an error. */
export async function readBackDigest(url) {
  const response = await fetch(url, { cache: "no-store" });
  if (response.status !== 200 || !response.body) throw new Error(`${url} answered ${response.status}`);
  const hash = createHash("sha256");
  for await (const bytes of response.body) hash.update(bytes);
  return hash.digest("hex");
}

/** The feed folder's own file operations. */
export function folderIo(root) {
  const releases = join(root, "releases");
  const feeds = join(root, "feeds");
  const atomic = (path, write) => {
    mkdirSync(dirname(path), { recursive: true });
    const partial = `${path}.part`;
    write(partial);
    renameSync(partial, path);
  };
  return {
    async place(source, version, name) {
      const target = join(releases, `v${version}`, name);
      atomic(target, (partial) => copyFileSync(source, partial));
    },
    async writeSidecar(version, name, text) {
      atomic(join(releases, `v${version}`, `${name}.sha256`), (partial) => writeFileSync(partial, text));
    },
    async stageFeed(name, text) {
      atomic(join(feeds, `${name}.next`), (partial) => writeFileSync(partial, text));
    },
    async commitFeed(name) {
      renameSync(join(feeds, `${name}.next`), join(feeds, name));
    },
    async versions() {
      if (!existsSync(releases)) return [];
      return readdirSync(releases)
        .map((entry) => /^v(\d+\.\d+\.\d+)$/.exec(entry)?.[1])
        .filter((version) => version !== undefined);
    },
    async removeVersion(version) {
      rmSync(join(releases, `v${version}`), { recursive: true, force: true });
    },
  };
}

/**
 * Publish one version to the feed folder.
 *
 * `files` are the version's release files (a path and the name they are
 * served under); `feedFiles` map a feed file's name to its new text, the
 * last of them (the Mac feed) switching last. `io` is the folder's operations
 * and `readBack(url)` answers the digest of what the address serves.
 *
 * Nothing in `feeds/` changes unless every placed file and sidecar read back
 * with its digest; a failure anywhere before that leaves the feed as it was.
 */
export async function publishVersion({
  version,
  files,
  feedFiles,
  baseUrl,
  io,
  readBack = readBackDigest,
  digest = sha256File,
  keep = KEEP_VERSIONS,
  log = () => {},
}) {
  parts(version);
  const placed = [];
  for (const { path, name } of files) {
    const sha256 = await digest(path);
    const sidecar = sidecarText(sha256, name);
    await io.place(path, version, name);
    await io.writeSidecar(version, name, sidecar);
    placed.push({ name, sha256, sidecar });
    log(`placed ${name}`);
  }
  const address = (name) => new URL(`releases/v${version}/${name}`, baseUrl).href;
  const sha256Of = (text) => createHash("sha256").update(text).digest("hex");
  for (const { name, sha256, sidecar } of placed) {
    const file = await readBack(address(name));
    if (file !== sha256) throw new Error(`${address(name)} reads back as ${file}, not ${sha256}`);
    const side = await readBack(address(`${name}.sha256`));
    if (side !== sha256Of(sidecar)) throw new Error(`${address(`${name}.sha256`)} does not read back as placed`);
    log(`read back ${name}`);
  }
  const names = Object.keys(feedFiles).sort(
    (a, b) => Number(a.endsWith("-mac.yml")) - Number(b.endsWith("-mac.yml")) || a.localeCompare(b),
  );
  for (const name of names) await io.stageFeed(name, feedFiles[name]);
  for (const name of names) {
    await io.commitFeed(name);
    log(`switched ${name}`);
  }
  const all = await io.versions();
  const newest = all.toSorted(compareVersions).reverse().slice(0, keep);
  for (const old of all) {
    if (old !== version && !newest.includes(old)) {
      await io.removeVersion(old);
      log(`removed v${old}`);
    }
  }
  return { placed: placed.map(({ name }) => name), switched: names };
}
