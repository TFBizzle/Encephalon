import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  createReleaseKeychain,
  moveReleaseIdentity,
  notaryAuth,
  PASSWORD_VARIABLE,
  releaseKeychainPath,
  storeNotaryProfile,
  takeSecret,
  withReleaseKeychain,
} from "../scripts/encephalon-release-keychain.mjs";

/**
 * The release keychain on the Mac that signs
 * (docs/encephalon/3-infrastructure.md, "Mac signing"). The intent is the
 * maintainer's ask for that Mac: notarize through a keychain profile and keep
 * the Developer ID key in its own locked keychain.
 *
 * The scripts run against stand-in `security` and `xcrun`
 * (tests/fixtures/release-keychain/), which keep a search list, a lock and a
 * password as files, so nothing here reaches a real keychain. The search-list
 * lock is the Mac's kernel file lock (scripts/local-codesign.mjs), which is
 * why these run on a Mac only.
 */

const fixtures = join(__dirname, "fixtures", "release-keychain");
const onMacOS = process.platform === "darwin";

// The shape `openssl rand -base64 32` prints, which is how the password is made.
const PASSWORD = "q3J0mXo1T7c9v2Lk8Yb5Zr4Wn6Hd1Sg0Pf3Ua7Ei9Bw=";
const LOGIN = "/Users/test/Library/Keychains/login.keychain-db";
const IDENTITY = "Developer ID Application: MAXIMILIAN COOK (5LX3D99YFX)";

const VARIABLES = [
  "ENCEPHALON_RELEASE_SIGNING_DIR",
  "INFINITARY_LOCAL_CODESIGN_DIR",
  "INFINITARY_SECURITY_BIN",
  "INFINITARY_CODESIGN_BIN",
  "ENCEPHALON_XCRUN_BIN",
  "FAKE_RELEASE_STATE",
  "FAKE_FAIL_AT",
  "FAKE_CODESIGN_FAILS",
  PASSWORD_VARIABLE,
];

let root: string;
let saved: Record<string, string | undefined>;

/** A scratch Mac: a search list holding the login keychain, and no release keychain yet. */
function scratch() {
  if (root) rmSync(root, { recursive: true, force: true });
  root = mkdtempSync(join(tmpdir(), "encephalon-release-keychain-"));
  process.env.ENCEPHALON_RELEASE_SIGNING_DIR = join(root, "release-signing");
  process.env.INFINITARY_LOCAL_CODESIGN_DIR = join(root, "local-codesign");
  process.env.INFINITARY_SECURITY_BIN = join(fixtures, "security.sh");
  process.env.ENCEPHALON_XCRUN_BIN = join(fixtures, "xcrun.sh");
  process.env.INFINITARY_CODESIGN_BIN = join(fixtures, "codesign.sh");
  process.env.FAKE_RELEASE_STATE = root;
  delete process.env.FAKE_FAIL_AT;
  delete process.env.FAKE_CODESIGN_FAILS;
  writeFileSync(join(root, "search-list"), `${LOGIN}\n`);
  // The keychain the certificate was installed in, holding that one identity.
  writeFileSync(join(root, "installed-in.keychain-db"), "login-password\nidentity\n");
}

const state = (name: string) => readFileSync(join(root, name), "utf8");
const searchList = () => state("search-list").split("\n").filter(Boolean);
const unlocked = () => existsSync(`${releaseKeychainPath()}.unlocked`);
const commandCount = () => Number(state("calls"));
const installedIn = () => join(root, "installed-in.keychain-db");
const holdsIdentity = (keychain: string) =>
  readFileSync(keychain, "utf8").split("\n").includes("identity");

beforeEach(() => {
  saved = Object.fromEntries(VARIABLES.map((name) => [name, process.env[name]]));
  scratch();
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
  root = "";
  for (const [name, value] of Object.entries(saved)) {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
});

describe.skipIf(!onMacOS)("the release keychain", () => {
  it("is locked and off the search list once created", () => {
    createReleaseKeychain(PASSWORD);

    expect(unlocked()).toBe(false);
    expect(searchList()).toEqual([LOGIN]);
  });

  it("is open and on the search list while the work runs, and only then", async () => {
    createReleaseKeychain(PASSWORD);

    const during = await withReleaseKeychain(PASSWORD, () => ({
      unlocked: unlocked(),
      list: searchList(),
    }));

    expect(during).toEqual({ unlocked: true, list: [releaseKeychainPath(), LOGIN] });
    expect(unlocked()).toBe(false);
    expect(searchList()).toEqual([LOGIN]);
  });

  it("refuses a password the keychain was not made with, and stays closed", async () => {
    createReleaseKeychain(PASSWORD);

    await expect(
      withReleaseKeychain("Zm9yZ2VkLXBhc3N3b3JkLW5vdC10aGUtb25lLWtlcHQ=", () => "signed"),
    ).rejects.toThrow("unlock-keychain failed");
    expect(unlocked()).toBe(false);
    expect(searchList()).toEqual([LOGIN]);
  });

  // Every point at which one `security` command of a run can fail, with the
  // work inside ending well and ending badly: the bound is every single
  // failure of one run, never two failures at once.
  it("ends locked and off the search list wherever a run fails, or says it may still be open", async () => {
    createReleaseKeychain(PASSWORD);
    const before = commandCount();
    await withReleaseKeychain(PASSWORD, () => "signed");
    const commands = commandCount() - before;
    // unlock; read and write the list; read and write the list; lock.
    expect(commands).toBe(6);

    for (const workFails of [false, true]) {
      for (let failing = 1; failing <= commands; failing++) {
        scratch();
        createReleaseKeychain(PASSWORD);
        process.env.FAKE_FAIL_AT = String(commandCount() + failing);
        const outcome = await withReleaseKeychain(PASSWORD, () => {
          if (workFails) throw new Error("codesign failed");
          return "signed";
        }).then(
          () => "reported done",
          (error: Error) => error.message,
        );
        const closed = !unlocked() && searchList().join() === LOGIN;
        const where = `command ${failing} fails, work ${workFails ? "fails" : "passes"}: ${outcome}`;

        expect(outcome, where).not.toBe("reported done");
        if (!closed) expect(outcome, where).toContain("the release keychain may still be open");
        // Only the two closing commands, the list write and the lock, can
        // leave it open: nothing later puts right a close that failed.
        if (failing <= 3) expect(closed, where).toBe(true);
        expect(searchList(), where).toContain(LOGIN);
      }
    }
  });

  it("keeps the password out of every program's arguments and environment", async () => {
    process.env[PASSWORD_VARIABLE] = PASSWORD;
    const password = takeSecret(process.env, PASSWORD_VARIABLE);
    createReleaseKeychain(password);

    const inherited = await withReleaseKeychain(password, () => {
      expect(unlocked()).toBe(true);
      return spawnSync(
        process.execPath,
        ["-e", "process.stdout.write(JSON.stringify(process.env))"],
        { encoding: "utf8" },
      ).stdout;
    });

    expect(JSON.parse(inherited)).toHaveProperty("FAKE_RELEASE_STATE", root);
    expect(inherited).not.toContain(PASSWORD);
    expect(state("argv").split("\n")).toContain("-i");
    expect(state("argv")).not.toContain(PASSWORD);
  });

  it("moves the Developer ID identity into the release keychain and out of where it was", async () => {
    createReleaseKeychain(PASSWORD);

    await moveReleaseIdentity({ password: PASSWORD, from: installedIn(), identity: IDENTITY });

    expect(holdsIdentity(releaseKeychainPath())).toBe(true);
    expect(holdsIdentity(installedIn())).toBe(false);
    expect(unlocked()).toBe(false);
    expect(searchList()).toEqual([LOGIN]);
    expect(state("argv")).not.toContain(PASSWORD);
  });

  // Every single failure of one move: each `security` command in turn, and
  // the test signature. The key may leave where it was only once the release
  // keychain has signed with it.
  it("deletes the key from where it was only after the release keychain signed with it", async () => {
    createReleaseKeychain(PASSWORD);
    const before = commandCount();
    await moveReleaseIdentity({ password: PASSWORD, from: installedIn(), identity: IDENTITY });
    const commands = commandCount() - before;
    expect(commands).toBe(13);

    const failures = [
      ...Array.from({ length: commands }, (_, index) => ({ command: index + 1, codesign: false })),
      { command: 0, codesign: true },
    ];
    for (const failure of failures) {
      scratch();
      createReleaseKeychain(PASSWORD);
      if (failure.codesign) process.env.FAKE_CODESIGN_FAILS = "1";
      else process.env.FAKE_FAIL_AT = String(commandCount() + failure.command);
      const outcome = await moveReleaseIdentity({
        password: PASSWORD,
        from: installedIn(),
        identity: IDENTITY,
      }).then(
        () => "reported done",
        (error: Error) => error.message,
      );
      const where = `${failure.codesign ? "the test signature" : `command ${failure.command}`} fails: ${outcome}`;

      expect(outcome, where).not.toBe("reported done");
      if (!holdsIdentity(installedIn())) {
        expect(existsSync(join(root, "signed")), where).toBe(true);
        expect(holdsIdentity(releaseKeychainPath()), where).toBe(true);
      }
    }
  });

  it("refuses to move out of a keychain that holds another identity too", async () => {
    createReleaseKeychain(PASSWORD);
    process.env.INFINITARY_SECURITY_BIN = join(fixtures, "two-identities.sh");

    await expect(
      moveReleaseIdentity({ password: PASSWORD, from: installedIn(), identity: IDENTITY }),
    ).rejects.toThrow(
      'holds "Developer ID Application: MAXIMILIAN COOK (5LX3D99YFX)", "Apple Development: max@example.com (7HQ2K9WX3D)"',
    );
    expect(holdsIdentity(installedIn())).toBe(true);
    expect(existsSync(join(root, "signed"))).toBe(false);
  });

  it("stores the notary key as a profile in the open keychain and leaves no key file", async () => {
    createReleaseKeychain(PASSWORD);

    await storeNotaryProfile({
      password: PASSWORD,
      keyId: "7XK2M9QW4R",
      issuer: "69a6de7f-03d1-47e3-e053-5b8c7c11a4d1",
      // Kept with its line breaks written as the two characters \n.
      privateKey:
        "-----BEGIN PRIVATE KEY-----\\nMIGTAgEAMBMGByqGSM49AgEGCCqGSM49AwEHBHkwdwIBAQQgc2NyYXRjaC1rZXkt\\nbm90LWEtcmVhbC1vbmUtanVzdC1zaGFwZWQtbGlrZS1pdA==\\n-----END PRIVATE KEY-----",
    });

    const keychain = releaseKeychainPath();
    const keyFile = state("xcrun-argv").trim().split(" ")[4] ?? "";
    expect(state("xcrun-argv").trim()).toBe(
      `notarytool store-credentials encephalon-notary --key ${keyFile} --key-id 7XK2M9QW4R --issuer 69a6de7f-03d1-47e3-e053-5b8c7c11a4d1 --keychain ${keychain}`,
    );
    expect(state("xcrun-key")).toBe(
      "-----BEGIN PRIVATE KEY-----\nMIGTAgEAMBMGByqGSM49AgEGCCqGSM49AwEHBHkwdwIBAQQgc2NyYXRjaC1rZXkt\nbm90LWEtcmVhbC1vbmUtanVzdC1zaGFwZWQtbGlrZS1pdA==\n-----END PRIVATE KEY-----\n",
    );
    expect(existsSync(join(root, "xcrun-saw-unlocked"))).toBe(true);
    expect(existsSync(keyFile)).toBe(false);
    expect(unlocked()).toBe(false);
    expect(notaryAuth(keychain)).toEqual([
      "--keychain-profile",
      "encephalon-notary",
      "--keychain",
      keychain,
    ]);
  });
});
