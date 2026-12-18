import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { scratchDir } from "./helpers/scratchDirs";

/**
 * `scripts/android-journeys.ts` uninstalls the app, with its data, from the device adb reaches. These run it with a
 * stand-in `adb` first on its PATH, which answers as a phone or an emulator would and writes down each call, and hold
 * that a run refuses before its first call that writes to a device unless the device is one emulator.
 */

vi.setConfig({ testTimeout: 10_000 });

const REPO = resolve(__dirname, "..");
const HOSTED = { GITHUB_ACTIONS: "true", RUNNER_ENVIRONMENT: "github-hosted" };
const WRITES = ["uninstall", "install", "reverse", "push", "emu"];

/** A stand-in adb: `devices` prints `listing`, `getprop ro.boot.qemu` prints `qemu`, and every call lands in `calls`. */
function standInAdb(listing: string, qemu: string): { bin: string; calls: () => string[] } {
  const bin = scratchDir("android-journeys-adb-");
  const log = join(bin, "calls.log");
  const script = [
    "#!/bin/sh",
    `printf '%s\\n' "$*" >> '${log}'`,
    'if [ "$1" = devices ]; then',
    `  printf '%s' '${listing}'`,
    "  exit 0",
    "fi",
    'case "$*" in',
    `  *"getprop ro.boot.qemu"*) echo '${qemu}'; exit 0 ;;`,
    "  *getprop*) echo; exit 0 ;;",
    "esac",
    "exit 1",
  ].join("\n");
  writeFileSync(join(bin, "adb"), `${script}\n`);
  chmodSync(join(bin, "adb"), 0o755);
  return {
    bin,
    calls: () => (existsSync(log) ? readFileSync(log, "utf8").trim().split("\n") : []),
  };
}

function runJourneys(bin: string, env: Record<string, string>) {
  return spawnSync(
    process.execPath,
    ["scripts/android-journeys.ts", "com.getinfinitary.app.journeys.HomeJourney"],
    {
      cwd: REPO,
      encoding: "utf8",
      env: { PATH: `${bin}:/usr/bin:/bin`, HOME: bin, ...env },
    },
  );
}

describe("an Android journey run on a device it may not wipe", () => {
  it("refuses a connected phone after reading only the device list", () => {
    const adb = standInAdb("List of devices attached\nR58M41ABCDE\tdevice\n", "");
    const run = runJourneys(adb.bin, HOSTED);
    expect(run.status).not.toBe(0);
    expect(run.stderr).toContain("R58M41ABCDE is not an Android emulator");
    expect(adb.calls()).toEqual(["devices"]);
  });

  it("refuses a phone beside an emulator until ANDROID_SERIAL names the emulator", () => {
    const adb = standInAdb(
      "List of devices attached\nR58M41ABCDE\tdevice\nemulator-5554\tdevice\n",
      "1",
    );
    const run = runJourneys(adb.bin, HOSTED);
    expect(run.status).not.toBe(0);
    expect(run.stderr).toContain("Set ANDROID_SERIAL");
    expect(
      adb.calls().filter((call) => WRITES.some((write) => call.split(" ").includes(write))),
    ).toEqual([]);
  });

  it("writes nothing to any device off GitHub's hosted runners while the app keeps an official identity", () => {
    const adb = standInAdb("List of devices attached\nR58M41ABCDE\tdevice\n", "");
    const run = runJourneys(adb.bin, {});
    expect(run.status).not.toBe(0);
    expect(
      adb.calls().filter((call) => WRITES.some((write) => call.split(" ").includes(write))),
    ).toEqual([]);
  });
});
