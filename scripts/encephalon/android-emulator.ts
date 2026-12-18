/**
 * What the Android journeys need before they touch a device (docs/encephalon/2-fork-and-workflow.md, "Platforms").
 * A journey run uninstalls the app, with its data, from the device adb reaches, installs a debug build there and
 * forwards ports to it, so it runs only on one Android emulator, which it pins by serial so no later adb or Gradle call
 * reaches a phone that is also attached. Off GitHub's hosted runners it also waits until Encephalon's Android app has
 * a package and a push project of its own: until then the package it removes is the official Infinitary app's.
 */
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

export const OFFICIAL_ANDROID_PACKAGE = "com.getinfinitary.app";
export const OFFICIAL_FIREBASE_PROJECT = "infinitary-9707c";

const BUILD_FILE = "android/app/build.gradle.kts";
const FIREBASE_FILE = "android/app/src/main/res/values/firebase.xml";

export type AdbAnswer = { status: number | null; stdout: string; stderr: string };
export type Adb = (args: string[]) => AdbAnswer;

export const systemAdb: Adb = (args) => {
  const result = spawnSync("adb", args, { encoding: "utf8" });
  if (result.error) throw new Error(`adb could not start: ${result.error.message}`);
  return { status: result.status, stdout: result.stdout, stderr: result.stderr };
};

/** The app's package, the `applicationId` its build file names. */
export function androidPackage(repo: string): string {
  const named = /^\s*applicationId\s*=\s*"([^"]+)"/m.exec(readFileSync(join(repo, BUILD_FILE), "utf8"))?.[1];
  if (!named) throw new Error(`${BUILD_FILE} names no applicationId`);
  return named;
}

/** The Firebase project the app registers its push token with, or null when it carries no Firebase config. */
export function firebaseProject(repo: string): string | null {
  const path = join(repo, FIREBASE_FILE);
  if (!existsSync(path)) return null;
  return /<string\s+name="project_id"[^>]*>([^<]+)</.exec(readFileSync(path, "utf8"))?.[1]?.trim() ?? null;
}

/**
 * A self-hosted runner sets `GITHUB_ACTIONS` too, so only `RUNNER_ENVIRONMENT` tells GitHub's own machines, whose
 * emulator starts empty and is thrown away with the job.
 */
export function onHostedRunner(env: NodeJS.ProcessEnv): boolean {
  return env.GITHUB_ACTIONS === "true" && env.RUNNER_ENVIRONMENT === "github-hosted";
}

/** Why the journeys may not run here while the app still carries the official Infinitary identities; empty when they may. */
export function sharedIdentities(repo: string, env: NodeJS.ProcessEnv): string[] {
  if (onHostedRunner(env)) return [];
  const shared: string[] = [];
  if (androidPackage(repo) === OFFICIAL_ANDROID_PACKAGE)
    shared.push(`${BUILD_FILE} gives the app the official Infinitary package ${OFFICIAL_ANDROID_PACKAGE}`);
  if (firebaseProject(repo) === OFFICIAL_FIREBASE_PROJECT)
    shared.push(`${FIREBASE_FILE} registers push tokens with the official Infinitary Firebase project ${OFFICIAL_FIREBASE_PROJECT}`);
  return shared;
}

type Listed = { serial: string; state: string };

/** Each serial `adb devices` lists, with its state: `device` once it answers, or `offline`, `unauthorized` and the like. */
export function listedDevices(listing: string): Listed[] {
  const lines = listing.split(/\r?\n/);
  const header = lines.findIndex((line) => line.startsWith("List of devices attached"));
  return lines
    .slice(header + 1)
    .map((line) => line.trim())
    .filter((line) => line !== "" && !line.startsWith("*"))
    .map((line) => {
      const [serial = "", state = ""] = line.split(/\s+/);
      return { serial, state };
    });
}

function property(adb: Adb, serial: string, name: string): string {
  const answer = adb(["-s", serial, "shell", "getprop", name]);
  return answer.status === 0 ? answer.stdout.trim() : "";
}

function chosenDevice(devices: Listed[], wanted: string | undefined): Listed {
  if (wanted) {
    const named = devices.find((one) => one.serial === wanted);
    if (!named) throw new Error(`ANDROID_SERIAL names ${wanted}, which adb does not list. Start that emulator first.`);
    return named;
  }
  const [only, ...others] = devices;
  if (!only) throw new Error("adb lists no device. Start an emulator the journeys may wipe.");
  if (others.length > 0)
    throw new Error(
      `adb lists ${devices.length} devices (${devices.map((one) => one.serial).join(", ")}). ` +
        "Set ANDROID_SERIAL to the serial of the one emulator the journeys may wipe.",
    );
  return only;
}

/**
 * The serial of the one emulator the journeys may wipe. Its name alone is not enough: adb names a device by the
 * serial the device reports, so the emulator's own system property must agree. API 31 and later images set
 * `ro.boot.qemu`, older ones `ro.kernel.qemu`.
 */
export function disposableEmulator(adb: Adb, env: NodeJS.ProcessEnv): string {
  const listed = adb(["devices"]);
  if (listed.status !== 0) throw new Error(`adb devices failed: ${listed.stderr || listed.stdout}`);
  const { serial, state } = chosenDevice(listedDevices(listed.stdout), env.ANDROID_SERIAL?.trim());
  if (state !== "device") throw new Error(`${serial} is ${state || "not ready"}. Wait until adb lists it as device.`);
  const notEmulator =
    `${serial} is not an Android emulator. The journeys uninstall the app and its data, so they run only on an ` +
    "emulator you can throw away, never on a phone.";
  if (!/^emulator-\d+$/.test(serial)) throw new Error(notEmulator);
  if (property(adb, serial, "ro.boot.qemu") !== "1" && property(adb, serial, "ro.kernel.qemu") !== "1")
    throw new Error(notEmulator);
  return serial;
}

/**
 * Checks this computer and device before a journey run writes anything to the device, and answers the emulator's
 * serial and the package to uninstall, or throws with every reason it refused and what would pass.
 */
export function requireJourneyDevice({
  repo,
  env = process.env,
  adb = systemAdb,
}: {
  repo: string;
  env?: NodeJS.ProcessEnv;
  adb?: Adb;
}): { serial: string; packageName: string } {
  const shared = sharedIdentities(repo, env);
  if (shared.length > 0)
    throw new Error(
      "The Android journeys run only on GitHub's hosted runners until Encephalon's Android app has a package and a " +
        `push project of its own, so they never uninstall the official Infinitary app: ${shared.join("; ")}.`,
    );
  return { serial: disposableEmulator(adb, env), packageName: androidPackage(repo) };
}
