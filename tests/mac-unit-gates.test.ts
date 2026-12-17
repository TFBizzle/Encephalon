import { globSync, mkdirSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { MAC_UNIT_FILES } from "../scripts/mac-unit-tests.ts";
import { scratchDir } from "./helpers/scratchDirs";
import { macOnlyFiles, macOnlyGates } from "./lint/macUnitGates";

/**
 * Every Vitest case only a Mac runs sits in a file the Mac lane runs
 * (docs/principles.md, 2026-10-28: "A test runs on the Mac only when it needs
 * a Mac"; docs/testing.md, "Tests that need a Mac"). Linux skips such a case,
 * and the full check's Mac lane runs only the files `scripts/mac-unit-tests.ts`
 * lists, so a case behind a macOS-only gate in any other file runs nowhere in
 * CI. INF-2625's plan asks for this check before the devices piece moves
 * `remoteLogin.test.ts`'s macOS-only download cases into a file of their own.
 */

/**
 * Every file Vitest's Node projects and browser project collect under `root`,
 * as `vitest.config.ts` includes them. Vitest collects files only, and a
 * failed browser test keeps its picture in a git-ignored folder that carries
 * its file's name (`tests/browser/__screenshots__/<file>.test.tsx/`), which
 * the patterns match too.
 */
function testFiles(root = "."): string[] {
  return globSync(["src/**/*.test.{ts,tsx}", "tests/**/*.test.{ts,tsx}"], {
    cwd: root,
    exclude: (path) => path.includes("node_modules"),
  })
    .filter((path) => statSync(join(root, path)).isFile())
    .sort();
}

describe("Mac-only cases", () => {
  it("sit in files the Mac lane runs", () => {
    const listed = new Set<string>(MAC_UNIT_FILES);
    const unlisted = [...macOnlyFiles(testFiles()).keys()].filter((file) => !listed.has(file));
    expect(unlisted).toEqual([]);
  });

  // ENCE-77: a failed browser test leaves such a folder behind, and reading it as a file fails the check above.
  it("are looked for in files, never in a folder that carries a test file's name", () => {
    const root = scratchDir("mac-unit-gates-");
    const browser = join("tests", "browser");
    const name = "devices-tab-phone-arrival.test.tsx";
    const pictures = join(root, browser, "__screenshots__", name);
    mkdirSync(pictures, { recursive: true });
    writeFileSync(
      join(
        pictures,
        "the-phone-card-opens-at-Get-the-app-unless-a-phone-is-listed--and-only-Join-makes-a-link-1.png",
      ),
      "",
    );
    writeFileSync(
      join(root, browser, name),
      `test("the phone card opens at Get the app unless a phone is listed", () => {});\n`,
    );
    expect(testFiles(root)).toEqual([join(browser, name)]);
  });

  it("read each gate as Linux and macOS see it", () => {
    const gates = (source: string) => macOnlyGates(source).map((gate) => gate.text.split("(")[0]);
    // The forms the project's own test files use, each read as it is written there.
    expect(
      gates(`describe.runIf(process.platform === "darwin")("a Mac's copy", () => {});`),
    ).toEqual(["describe.runIf"]);
    expect(gates(`it.skipIf(process.platform !== "darwin")("a Mac fact", () => {});`)).toEqual([
      "it.skipIf",
    ]);
    expect(
      gates(
        `const SSH_SERVER_AVAILABLE = sshServerAvailable();\n` +
          `describe.runIf(SSH_SERVER_AVAILABLE)("adding by its address", () => {});\n` +
          `describe.runIf(SSH_SERVER_AVAILABLE && process.platform === "darwin")("downloads", () => {});`,
      ),
    ).toEqual(["describe.runIf"]);
    expect(
      gates(
        `const onMacOS = process.platform === "darwin";\n` +
          `describe.skipIf(onMacOS)("off macOS", () => {});\n` +
          `describe.skipIf(!onMacOS)("signing opens the keychain", () => {});`,
      ),
    ).toEqual(["describe.skipIf"]);
    // A gate that only Windows or an opt-in decides runs on Linux too.
    expect(gates(`describe.skipIf(process.platform === "win32")("locks", () => {});`)).toEqual([]);
    expect(
      gates(
        `const enabled = process.env.KEYCHAIN === "1";\nit.runIf(enabled)("scratch", () => {});`,
      ),
    ).toEqual([]);
    expect(gates(`it.runIf(process.platform === "linux")("avahi", () => {});`)).toEqual([]);
  });
});
