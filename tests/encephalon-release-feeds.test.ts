import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { parseBuilds } from "../src/core/update/releaseBuilds";
import { PUBLIC_RELEASE_NAMES } from "../src/core/update/releaseSource";

/**
 * Intent: the captain's "I want Linux, Mac and windows" (ENCE-336's systems
 * answer). One release's feed files, written by scripts/release-feeds.ts from
 * stand-in installers and the Linux manifest scripts/linux-recipes.ts writes,
 * are read by the app's own builds reader and offer the version to all three
 * systems at the feed's own address.
 */

const root = resolve(__dirname, "..");
const version = "0.1.32";
const feed = "https://tfbss-mac-mini.tail179aad.ts.net/";
let scratch: string;
let feeds: string;

const runNode = (args: string[]) => {
  const result = spawnSync(process.execPath, args, { cwd: root, encoding: "utf8" });
  if (result.status !== 0) throw new Error(`${args[0]} failed: ${result.stderr}`);
  return result.stdout;
};

beforeAll(() => {
  scratch = mkdtempSync(join(tmpdir(), "encephalon-feeds-"));
  const files = (folder: string, names: string[]) => {
    mkdirSync(join(scratch, folder), { recursive: true });
    for (const name of names) writeFileSync(join(scratch, folder, name), `stand-in ${name}`);
  };
  files("mac", [`Encephalon-${version}-universal.zip`, `Encephalon-${version}-mac-universal.dmg`]);
  files("windows", [
    `Encephalon-${version}-windows-x64-setup.exe`,
    `Encephalon-${version}-windows-x64.zip`,
  ]);
  files("x64", [
    `encephalon-${version}-linux-amd64.deb`,
    `encephalon-${version}-linux-x86_64.rpm`,
    `encephalon-${version}-linux-x86_64.AppImage`,
  ]);
  files("arm64", [
    `encephalon-${version}-linux-arm64.deb`,
    `encephalon-${version}-linux-aarch64.rpm`,
    `encephalon-${version}-linux-arm64.AppImage`,
  ]);
  runNode([
    "scripts/linux-recipes.ts",
    "release",
    "--version",
    version,
    "--packages",
    join(scratch, "x64"),
    "--packages",
    join(scratch, "arm64"),
    "--out",
    join(scratch, "linux"),
  ]);
  feeds = join(scratch, "feeds");
  mkdirSync(feeds);
  runNode([
    "scripts/release-feeds.ts",
    "--directory",
    feeds,
    "--version",
    version,
    "--channel",
    "stable",
    "--source-commit",
    "a".repeat(40),
    "--zip",
    join(scratch, "mac", `Encephalon-${version}-universal.zip`),
    "--dmg",
    join(scratch, "mac", `Encephalon-${version}-mac-universal.dmg`),
    "--linux",
    join(scratch, "linux", "manifest.json"),
    "--windows",
    join(scratch, "windows", `Encephalon-${version}-windows-x64-setup.exe`),
    "--windows-zip",
    join(scratch, "windows", `Encephalon-${version}-windows-x64.zip`),
  ]);
}, 120_000);

afterAll(() => rmSync(scratch, { recursive: true, force: true }));

describe("one release's feed files", () => {
  const stable = () => {
    const builds = parseBuilds(
      JSON.parse(readFileSync(join(feeds, "encephalon-builds.json"), "utf8")),
      PUBLIC_RELEASE_NAMES,
    );
    const entry = builds?.channels.stable;
    if (!entry) throw new Error("the builds file has no stable entry the app reads");
    return entry;
  };
  const at = (name: string) => `${feed}releases/v${version}/${name}`;

  it("offer the version to Mac, Windows and Linux, each at the feed's own address", () => {
    const { systems, version: offered } = stable();
    expect(offered).toBe(version);
    expect(systems.macos?.arm64?.zip?.url).toBe(at(`Encephalon-${version}-universal.zip`));
    expect(systems.macos?.x64?.dmg?.url).toBe(at(`Encephalon-${version}-mac-universal.dmg`));
    expect(systems.windows?.x64?.exe?.url).toBe(at(`Encephalon-${version}-windows-x64-setup.exe`));
    expect(systems.windows?.x64?.zip?.url).toBe(at(`Encephalon-${version}-windows-x64.zip`));
    expect(systems.linux?.x64?.deb?.url).toBe(at(`encephalon-${version}-linux-amd64.deb`));
    expect(systems.linux?.arm64?.appimage?.url).toBe(
      at(`encephalon-${version}-linux-arm64.AppImage`),
    );
  });

  it("name the same version in the Mac feed the updater reads", () => {
    const mac = JSON.parse(readFileSync(join(feeds, "latest-mac.yml"), "utf8"));
    expect(mac.version).toBe(version);
    expect(mac.path).toBe(at(`Encephalon-${version}-universal.zip`));
    expect(readdirSync(feeds)).toEqual(
      expect.arrayContaining([
        "latest-mac.yml",
        "encephalon-builds.json",
        "encephalon-updates.json",
      ]),
    );
  });
});

/**
 * Intent: the captain's go and the plan's numbering (ENCE-336): the release
 * script says what it would do before it does anything, and takes downloads
 * only for the next version, tagged on the commit given, whose files match
 * their SHA256SUMS. A bare local repository stands in for the project's remote.
 */
describe.skipIf(process.platform !== "darwin")("the release script's commands", () => {
  let home: string;
  let remote: string;
  let first: string;
  let second: string;
  const git = (cwd: string, ...args: string[]) => {
    const env = Object.fromEntries(
      Object.entries(process.env).filter(([name]) => !name.startsWith("GIT_")),
    );
    const result = spawnSync(
      "git",
      ["-c", "user.name=check", "-c", "user.email=check@example.invalid", ...args],
      { cwd, encoding: "utf8", env },
    );
    if (result.status !== 0) throw new Error(`git ${args[0]} failed: ${result.stderr}`);
    return result.stdout.trim();
  };
  const release = (...args: string[]) =>
    spawnSync(process.execPath, ["scripts/encephalon-release.mjs", ...args], {
      cwd: root,
      encoding: "utf8",
      env: { ...process.env, HOME: home, ENCEPHALON_RELEASE_REMOTE: remote },
    });
  const folder = (name: string, files: Record<string, string>, damaged = false) => {
    const dir = join(home, "downloads", name);
    mkdirSync(dir, { recursive: true });
    const sums: string[] = [];
    for (const [file, text] of Object.entries(files)) {
      writeFileSync(join(dir, file), damaged ? `${text} damaged` : text);
      sums.push(`${createHash("sha256").update(text).digest("hex")}  ${file}`);
    }
    writeFileSync(join(dir, "SHA256SUMS"), `${sums.join("\n")}\n`);
    return dir;
  };
  const downloads = (damaged = false) => ({
    windows: folder(
      damaged ? "windows-damaged" : "windows",
      {
        "Encephalon-0.1.32-windows-x64-setup.exe": "installer",
        "Encephalon-0.1.32-windows-x64.zip": "zip",
      },
      damaged,
    ),
    x64: folder("x64", { "encephalon-0.1.32-linux-amd64.deb": "deb" }),
    arm: folder("arm", { "encephalon-0.1.32-linux-arm64.deb": "arm deb" }),
  });
  const take = (version: string, commit: string, d = downloads()) =>
    release(
      "take-downloads",
      "--version",
      version,
      "--commit",
      commit,
      "--windows",
      d.windows,
      "--linux-x64",
      d.x64,
      "--linux-arm64",
      d.arm,
    );

  beforeAll(() => {
    home = join(scratch, "home");
    remote = join(scratch, "remote.git");
    const work = join(scratch, "work");
    mkdirSync(home);
    git(scratch, "init", "--bare", "-b", "main", remote);
    git(scratch, "init", "-b", "main", work);
    writeFileSync(join(work, "a.txt"), "one");
    git(work, "add", "-A");
    git(work, "commit", "-m", "one");
    first = git(work, "rev-parse", "HEAD");
    git(work, "tag", "encephalon-v0.1.31");
    writeFileSync(join(work, "a.txt"), "two");
    git(work, "commit", "-am", "two");
    second = git(work, "rev-parse", "HEAD");
    git(work, "tag", "encephalon-v0.1.32");
    git(work, "push", remote, "main", "--tags");
  });

  it("plan names the next version above the newest tag and main's head, and changes nothing", () => {
    const result = release("plan");
    expect(result.stdout).toBe(`version: 0.1.33\ncommit: ${second}\ntag: encephalon-v0.1.33\n`);
    expect(readdirSync(home)).toEqual([]);
  });

  it("take-downloads refuses a version that is not the next one above the other tags", () => {
    const result = take("0.1.31", first);
    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain("the next version is 0.1.33, not 0.1.31");
  });

  it("take-downloads refuses a tag that sits on another commit", () => {
    const result = take("0.1.32", first);
    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain(`encephalon-v0.1.32 is ${second}, not ${first}`);
  });

  it("take-downloads refuses a download that does not match its SHA256SUMS, and keeps nothing", () => {
    const result = take("0.1.32", second, downloads(true));
    expect(result.status).not.toBe(0);
    expect(result.stderr).toMatch(/Encephalon-0\.1\.32-windows-x64-setup\.exe is /);
    expect(readdirSync(home)).toEqual(["downloads"]);
  });

  it("release refuses a version whose downloads were not taken", () => {
    const result = release("release", "--version", "0.1.32");
    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain("run take-downloads for 0.1.32 first");
  });

  it("take-downloads keeps checked downloads, and release without --go only says what it would do", () => {
    const taken = take("0.1.32", second);
    expect(taken.status, taken.stderr).toBe(0);
    const kept = join(home, ".encephalon", "release-work", "0.1.32");
    expect(readFileSync(join(kept, "windows", "Encephalon-0.1.32-windows-x64.zip"), "utf8")).toBe(
      "zip",
    );
    const before = readdirSync(kept).sort();
    const said = release("release", "--version", "0.1.32");
    expect(said.status, said.stderr).toBe(0);
    expect(said.stdout).toContain(
      `Would release Encephalon 0.1.32 from ${second} as encephalon-v0.1.32`,
    );
    expect(said.stdout).toContain("Nothing changed.");
    expect(readdirSync(kept).sort()).toEqual(before);
  });
});
