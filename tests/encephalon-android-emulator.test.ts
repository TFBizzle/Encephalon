import { mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  type Adb,
  androidPackage,
  listedDevices,
  OFFICIAL_ANDROID_PACKAGE,
  OFFICIAL_FIREBASE_PROJECT,
  requireJourneyDevice,
} from "../scripts/encephalon/android-emulator.ts";
import { scratchDir } from "./helpers/scratchDirs";

/**
 * The Android journeys uninstall the app and its data from the device adb reaches. With Encephalon's Android app
 * still on the official Infinitary package, a run on a connected phone would remove the official app (found while
 * reviewing upstream v0.8.19's `scripts/android-journeys.ts`), so the guard in front of it is held here against a
 * stand-in adb that answers as each kind of device would.
 */

const OWN_PACKAGE = "com.tfbizzle.encephalon";
const HOSTED = { GITHUB_ACTIONS: "true", RUNNER_ENVIRONMENT: "github-hosted" };

type Device = { serial: string; state?: string; props?: Partial<Record<string, string>> };

/** A stand-in adb that lists `devices` and answers `getprop`, recording every call it was given. */
function standInAdb(devices: Device[]): { adb: Adb; calls: string[][] } {
  const calls: string[][] = [];
  const adb: Adb = (args) => {
    calls.push(args);
    if (args[0] === "devices") {
      const rows = devices.map((one) => `${one.serial}\t${one.state ?? "device"}`);
      return {
        status: 0,
        stdout: ["List of devices attached", ...rows, ""].join("\n"),
        stderr: "",
      };
    }
    const [flag, serial, shell, getprop, name = ""] = args;
    const device = devices.find((one) => one.serial === serial);
    if (flag === "-s" && shell === "shell" && getprop === "getprop" && device)
      return { status: 0, stdout: `${device.props?.[name] ?? ""}\n`, stderr: "" };
    return { status: 1, stdout: "", stderr: `stand-in adb has no answer for ${args.join(" ")}` };
  };
  return { adb, calls };
}

function repoWith({ packageName, firebase }: { packageName: string; firebase?: string }): string {
  const repo = scratchDir("encephalon-android-");
  mkdirSync(join(repo, "android/app/src/main/res/values"), { recursive: true });
  writeFileSync(
    join(repo, "android/app/build.gradle.kts"),
    `android {\n    namespace = "com.getinfinitary.app"\n    defaultConfig {\n        applicationId = "${packageName}"\n    }\n}\n`,
  );
  if (firebase)
    writeFileSync(
      join(repo, "android/app/src/main/res/values/firebase.xml"),
      `<resources>\n    <string name="project_id" translatable="false">${firebase}</string>\n</resources>\n`,
    );
  return repo;
}

const emulator: Device = { serial: "emulator-5554", props: { "ro.boot.qemu": "1" } };
const phone: Device = { serial: "R58M41ABCDE", props: {} };

describe("the device an Android journey run may write to", () => {
  it("refuses a connected phone after reading only the device list", () => {
    const { adb, calls } = standInAdb([phone]);
    expect(() =>
      requireJourneyDevice({ repo: repoWith({ packageName: OWN_PACKAGE }), env: {}, adb }),
    ).toThrow("R58M41ABCDE is not an Android emulator");
    expect(calls).toEqual([["devices"]]);
  });

  it("refuses a device that takes an emulator's serial but is not one by its system properties", () => {
    const { adb, calls } = standInAdb([
      { serial: "emulator-5554", props: { "ro.boot.qemu": "0" } },
    ]);
    expect(() =>
      requireJourneyDevice({ repo: repoWith({ packageName: OWN_PACKAGE }), env: {}, adb }),
    ).toThrow("emulator-5554 is not an Android emulator");
    expect(calls.every((call) => call[0] === "devices" || call.includes("getprop"))).toBe(true);
  });

  it("accepts the one attached emulator, by the property newer and older images set", () => {
    const repo = repoWith({ packageName: OWN_PACKAGE });
    for (const props of [{ "ro.boot.qemu": "1" }, { "ro.kernel.qemu": "1" }]) {
      const { adb } = standInAdb([{ serial: "emulator-5556", props }]);
      expect(requireJourneyDevice({ repo, env: {}, adb })).toEqual({
        serial: "emulator-5556",
        packageName: OWN_PACKAGE,
      });
    }
  });

  it("asks for ANDROID_SERIAL when a phone is attached beside the emulator, and pins the one it names", () => {
    const repo = repoWith({ packageName: OWN_PACKAGE });
    const { adb } = standInAdb([phone, emulator]);
    expect(() => requireJourneyDevice({ repo, env: {}, adb })).toThrow(
      "adb lists 2 devices (R58M41ABCDE, emulator-5554). Set ANDROID_SERIAL",
    );
    expect(
      requireJourneyDevice({ repo, env: { ANDROID_SERIAL: "emulator-5554" }, adb }).serial,
    ).toBe("emulator-5554");
    expect(() =>
      requireJourneyDevice({ repo, env: { ANDROID_SERIAL: "R58M41ABCDE" }, adb }),
    ).toThrow("R58M41ABCDE is not an Android emulator");
    expect(() =>
      requireJourneyDevice({ repo, env: { ANDROID_SERIAL: "emulator-5580" }, adb }),
    ).toThrow("ANDROID_SERIAL names emulator-5580, which adb does not list");
  });

  it("refuses an emulator adb cannot use yet, and an empty device list", () => {
    const repo = repoWith({ packageName: OWN_PACKAGE });
    expect(() =>
      requireJourneyDevice({
        repo,
        env: {},
        adb: standInAdb([{ ...emulator, state: "offline" }]).adb,
      }),
    ).toThrow("emulator-5554 is offline");
    expect(() => requireJourneyDevice({ repo, env: {}, adb: standInAdb([]).adb })).toThrow(
      "adb lists no device",
    );
  });
});

describe("the identities an Android journey run needs off GitHub's hosted runners", () => {
  it("refuses before asking adb anything while the app keeps the official package and push project", () => {
    const { adb, calls } = standInAdb([emulator]);
    const repo = repoWith({
      packageName: OFFICIAL_ANDROID_PACKAGE,
      firebase: OFFICIAL_FIREBASE_PROJECT,
    });
    let refusal = "";
    try {
      requireJourneyDevice({ repo, env: {}, adb });
    } catch (error) {
      refusal = (error as Error).message;
    }
    expect(refusal).toContain(`the official Infinitary package ${OFFICIAL_ANDROID_PACKAGE}`);
    expect(refusal).toContain(
      `the official Infinitary Firebase project ${OFFICIAL_FIREBASE_PROJECT}`,
    );
    expect(calls).toEqual([]);
  });

  it("refuses the official push project alone once the package is Encephalon's own", () => {
    const repo = repoWith({ packageName: OWN_PACKAGE, firebase: OFFICIAL_FIREBASE_PROJECT });
    expect(() => requireJourneyDevice({ repo, env: {}, adb: standInAdb([emulator]).adb })).toThrow(
      /Firebase project infinitary-9707c\.$/,
    );
  });

  it("holds a self-hosted runner to the same rule as a person's computer", () => {
    const repo = repoWith({ packageName: OFFICIAL_ANDROID_PACKAGE });
    const env = { GITHUB_ACTIONS: "true", RUNNER_ENVIRONMENT: "self-hosted" };
    expect(() => requireJourneyDevice({ repo, env, adb: standInAdb([emulator]).adb })).toThrow(
      "run only on GitHub's hosted runners",
    );
  });

  it("lets a hosted runner's throwaway emulator run the official package, still only on an emulator", () => {
    const repo = repoWith({
      packageName: OFFICIAL_ANDROID_PACKAGE,
      firebase: OFFICIAL_FIREBASE_PROJECT,
    });
    expect(requireJourneyDevice({ repo, env: HOSTED, adb: standInAdb([emulator]).adb })).toEqual({
      serial: "emulator-5554",
      packageName: OFFICIAL_ANDROID_PACKAGE,
    });
    expect(() => requireJourneyDevice({ repo, env: HOSTED, adb: standInAdb([phone]).adb })).toThrow(
      "is not an Android emulator",
    );
  });

  it("runs off the hosted runners once the package and push project are Encephalon's own", () => {
    const repo = repoWith({ packageName: OWN_PACKAGE, firebase: "encephalon-own" });
    expect(
      requireJourneyDevice({ repo, env: {}, adb: standInAdb([emulator]).adb }).packageName,
    ).toBe(OWN_PACKAGE);
  });
});

describe("reading adb and the app's build", () => {
  it("lists devices past the lines adb prints while its server starts", () => {
    const listing =
      "* daemon not running; starting now at tcp:5037\n* daemon started successfully\n" +
      "List of devices attached\nemulator-5554\tdevice\nR58M41ABCDE\tunauthorized\n\n";
    expect(listedDevices(listing)).toEqual([
      { serial: "emulator-5554", state: "device" },
      { serial: "R58M41ABCDE", state: "unauthorized" },
    ]);
  });

  it("reads the package this repository's own Android build file names", () => {
    expect(androidPackage(resolve(__dirname, ".."))).toMatch(
      /^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$/,
    );
  });
});
