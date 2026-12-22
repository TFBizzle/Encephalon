import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import {
  checkNames,
  checkPaths,
  filesRunBy,
  main,
  nameCarries,
  resolveVersion,
  tagVersion,
} from "../scripts/encephalon/release-source.mjs";

/**
 * Intent: the captain's ask that the Windows and Linux release builds take
 * their version and source from the release tag, not a typed input. ENCE-515
 * left the version out and got files named 0.1.30 under tag 0.1.31; ENCE-105
 * built tag encephalon-v0.1.1 with a workflow that ran a test file the tag
 * lacked. A build from a tag carries the tag's version, a built file whose
 * name carries another fails plainly, and a tag whose tree lacks a file the
 * workflow runs fails plainly.
 */

const root = resolve(__dirname, "..");
const workflow = (file: string) => readFileSync(join(root, ".github/workflows", file), "utf8");
const scratch = mkdtempSync(join(tmpdir(), "encephalon-release-source-"));
afterAll(() => rmSync(scratch, { recursive: true, force: true }));

describe("the version a build carries", () => {
  it("is the release tag's when no version is typed, as in ENCE-515", () => {
    expect(resolveVersion({ ref: "encephalon-v0.1.31", packageJsonVersion: "0.1.30" })).toBe(
      "0.1.31",
    );
    expect(
      resolveVersion({ ref: "refs/tags/encephalon-v0.1.31", packageJsonVersion: "0.1.30" }),
    ).toBe("0.1.31");
  });

  it("is the typed version for a branch, else the package's", () => {
    expect(
      resolveVersion({ ref: "main", packageVersion: "0.1.40", packageJsonVersion: "0.1.30" }),
    ).toBe("0.1.40");
    expect(resolveVersion({ ref: "main", packageJsonVersion: "0.1.30" })).toBe("0.1.30");
  });

  it("fails in plain words when a typed version names another than the tag's", () => {
    expect(() =>
      resolveVersion({
        ref: "encephalon-v0.1.31",
        packageVersion: "0.1.30",
        packageJsonVersion: "0.1.30",
      }),
    ).toThrow("asked for version 0.1.30, but the tag encephalon-v0.1.31 is version 0.1.31");
    expect(
      resolveVersion({
        ref: "encephalon-v0.1.31",
        packageVersion: "0.1.31",
        packageJsonVersion: "0.1.30",
      }),
    ).toBe("0.1.31");
  });

  it("reads no version from a tag that is not an Encephalon release", () => {
    expect(tagVersion("v0.8.20")).toBe("");
    expect(tagVersion("encephalon-v0.1.32-rc")).toBe("0.1.32-rc");
    expect(tagVersion("encephalon-v0.1")).toBe("");
  });
});

describe("a built file's name", () => {
  const built = [
    "Encephalon-0.1.31-windows-x64-setup.exe",
    "Encephalon-0.1.31-windows-x64.zip",
    "encephalon-0.1.31-linux-x64.deb",
  ];

  it("passes when every file carries the version", () => {
    expect(() => checkNames("0.1.31", built)).not.toThrow();
  });

  it("fails when files carry the package's version instead, as in ENCE-515", () => {
    expect(() => checkNames("0.1.31", ["dist/Encephalon-0.1.30-windows-x64.zip"])).toThrow(
      "Encephalon-0.1.30-windows-x64.zip, whose name does not carry version 0.1.31",
    );
  });

  it("does not take 0.1.3 for 0.1.30 or 0.1.3-alpha.1", () => {
    expect(nameCarries("Encephalon-0.1.30-windows-x64.zip", "0.1.3")).toBe(false);
    expect(nameCarries("Encephalon-0.1.3-alpha.1-windows-x64.zip", "0.1.3")).toBe(false);
    expect(nameCarries("Encephalon-0.1.3-alpha.1-windows-x64.zip", "0.1.3-alpha.1")).toBe(true);
    expect(nameCarries("Encephalon-10.1.3-windows-x64.zip", "0.1.3")).toBe(false);
  });

  it("fails when nothing was built", () => {
    expect(() => checkNames("0.1.31", [])).toThrow("produced no file");
  });
});

describe("the files a workflow's jobs run", () => {
  it("name only files the source holds, for every build job at this commit", () => {
    for (const [file, jobs] of [
      ["windows.yml", ["build", "tests", "check"]],
      ["linux-packages.yml", ["build", "check"]],
      ["linux-packages.yml", ["build-arm64", "check-arm64"]],
    ] as const) {
      expect(() =>
        checkPaths(workflow(file), [...jobs], (path) => existsSync(join(root, path)), ""),
      ).not.toThrow();
    }
  });

  it("reads run steps only, never a comment or the tooling checkout's own paths", () => {
    const files = filesRunBy(workflow("windows.yml"), "build");
    expect(files).toContain("scripts/build-tailscale.ts");
    expect(files).toContain("electron-builder.win.yml");
    expect(files).not.toContain("scripts/encephalon/release-source.mjs");
    expect(files).not.toContain("packaging/generated/release-notes.json");
  });

  it("fails in plain words naming the tag and the file its tree lacks, as in ENCE-105", () => {
    const tests = filesRunBy(workflow("windows.yml"), "tests");
    expect(tests.length).toBeGreaterThan(0);
    const lacking = tests[0];
    expect(() =>
      checkPaths(
        workflow("windows.yml"),
        ["tests"],
        (path) => path !== lacking,
        "encephalon-v0.1.1",
      ),
    ).toThrow(`encephalon-v0.1.1 lacks ${lacking}, which the build runs`);
  });

  it("fails for a job the workflow does not have", () => {
    expect(() => filesRunBy(workflow("windows.yml"), "no-such-job")).toThrow("no job no-such-job");
  });
});

describe("the command a workflow runs", () => {
  it("answers the tag's version from a tree whose package.json says another", () => {
    const tree = join(scratch, "tree");
    mkdirSync(tree);
    writeFileSync(join(tree, "package.json"), JSON.stringify({ version: "0.1.30" }));
    expect(main(["resolve"], { REF: "encephalon-v0.1.31" }, tree)).toBe("0.1.31\n");
    expect(() =>
      main(["resolve"], { REF: "encephalon-v0.1.31", PACKAGE_VERSION: "0.1.30" }, tree),
    ).toThrow("Leave the version out");
  });

  it("fails on a built file of another version and passes on the right one", () => {
    const built = join(scratch, "Encephalon-0.1.30-windows-x64.zip");
    writeFileSync(built, "");
    expect(() => main(["names", "0.1.31", built], {})).toThrow("does not carry version 0.1.31");
    expect(main(["names", "0.1.30", built], {})).toBe("");
  });

  it("fails when a glob of built files matched nothing", () => {
    expect(() => main(["names", "0.1.31", join(scratch, "dist/*.deb")], {})).toThrow(
      "produced no file",
    );
  });
});
