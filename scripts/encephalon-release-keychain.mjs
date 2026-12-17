// Encephalon's release keychain on the Mac that signs
// (docs/encephalon/3-infrastructure.md, "Mac signing").
//
// The Developer ID key and the notary profile live in one keychain file of
// their own. That file is locked and off the user search list except while a
// release signs, so a program running as the same user cannot sign as
// Encephalon between releases, which it can while the key sits in the login
// keychain with codesign allowed on it.
//
// The keychain's password reaches this process in one environment variable,
// from the app's Secrets or a person's terminal, and goes no further: it is
// taken out of the environment before any other program starts, and it
// reaches `security` on standard input, never on a command line, where every
// process of the same user could read it.

import { spawn, spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  parseKeychainSearchList,
  prependKeychainOnSearchList,
  runUnderSearchListLock,
  searchListWithout,
} from "./local-codesign.mjs";

export const PASSWORD_VARIABLE = "ENCEPHALON_RELEASE_KEYCHAIN_PASSWORD";
export const BUNDLE_PASSWORD_VARIABLE = "ENCEPHALON_RELEASE_P12_PASSWORD";
export const NOTARY_PROFILE = "encephalon-notary";

const SECURITY = "/usr/bin/security";
const CODESIGN = "/usr/bin/codesign";
const XCRUN = "/usr/bin/xcrun";
const SIGNING_DIR_VARIABLE = "ENCEPHALON_RELEASE_SIGNING_DIR";

// Seconds an unlocked keychain stays open with nothing using it. It bounds
// what a run killed before it could lock leaves behind.
const IDLE_LOCK_SECONDS = 3600;

export function releaseSigningDir() {
  return process.env[SIGNING_DIR_VARIABLE] || join(homedir(), ".encephalon", "release-signing");
}

export function releaseKeychainPath() {
  return join(releaseSigningDir(), "encephalon-release.keychain-db");
}

/** Test seam, honored only when the keychain's folder is overridden, as scripts/local-codesign.mjs does. */
function tool(fallback, variable) {
  const override = process.env[variable];
  return override && process.env[SIGNING_DIR_VARIABLE] ? override : fallback;
}

const securityBin = () => tool(SECURITY, "INFINITARY_SECURITY_BIN");
const codesignBin = () => tool(CODESIGN, "INFINITARY_CODESIGN_BIN");
const xcrunBin = () => tool(XCRUN, "ENCEPHALON_XCRUN_BIN");

/**
 * Take a secret out of the environment: the value comes back and the variable
 * is gone, so no program this process starts inherits it.
 */
export function takeSecret(env, variable) {
  const value = env[variable];
  delete env[variable];
  return value === undefined || value === "" ? undefined : value;
}

// `security -i` splits its input on spaces and reads quotes, so a word must
// hold nothing it would read as syntax.
function word(value, what) {
  if (typeof value !== "string" || !/^[A-Za-z0-9+/=_.:,@-]+$/.test(value)) {
    throw new Error(`${what} holds a character the keychain command cannot take on its input`);
  }
  return value;
}

function quoted(path) {
  if (typeof path !== "string" || path.length === 0 || /["\\\n\r\0]/.test(path)) {
    throw new Error("refusing a keychain path with a quote, a backslash or a line break");
  }
  return `"${path}"`;
}

function fail(what, result) {
  const error = new Error(
    `security ${what} failed (exit ${result.status}): ${(result.stderr ?? "").trim()}`,
  );
  error.status = result.status;
  throw error;
}

function security(args) {
  const result = spawnSync(securityBin(), args, { encoding: "utf8" });
  if (result.error) throw result.error;
  if (result.status !== 0) fail(args[0], result);
  return result.stdout ?? "";
}

/**
 * One `security` command given on standard input, for the commands that take
 * a password. In that mode `security` can end with status 0 after a command
 * failed, so its own error line decides as well.
 */
function securityOnInput(what, line) {
  const result = spawnSync(securityBin(), ["-i"], { encoding: "utf8", input: `${line}\n` });
  if (result.error) throw result.error;
  if (result.status !== 0 || /^security: /m.test(result.stderr ?? "")) fail(what, result);
}

function dropFromSearchList(keychain) {
  const status = runUnderSearchListLock(process.execPath, [
    fileURLToPath(import.meta.url),
    "drop-from-search-list",
    keychain,
  ]);
  if (status !== 0) throw new Error(`taking the release keychain off the search list failed (exit ${status})`);
}

/** Runs under the search-list lock (dropFromSearchList): reads the list and writes it back without the keychain. */
function dropFromSearchListUnderLock(keychain) {
  const current = parseKeychainSearchList(security(["list-keychains", "-d", "user"]));
  const { kept, removed } = searchListWithout(current, keychain);
  if (removed) security(["list-keychains", "-d", "user", "-s", ...kept]);
}

function unlock(keychain, password) {
  if (password === undefined) {
    // No stored password: `security` asks for it on the terminal itself.
    const result = spawnSync(securityBin(), ["unlock-keychain", keychain], { stdio: "inherit" });
    if (result.error) throw result.error;
    if (result.status !== 0) fail("unlock-keychain", { status: result.status, stderr: "" });
    return;
  }
  securityOnInput(
    "unlock-keychain",
    `unlock-keychain -p ${word(password, "the keychain password")} ${quoted(keychain)}`,
  );
}

/**
 * Take the keychain off the search list and lock it. Each step runs even when
 * the other failed, and a failure of either is thrown: the caller must never
 * report a release as done while its keychain may still be open.
 */
export function closeReleaseKeychain(keychain = releaseKeychainPath()) {
  const failures = [];
  for (const step of [() => dropFromSearchList(keychain), () => security(["lock-keychain", keychain])]) {
    try {
      step();
    } catch (error) {
      failures.push(error instanceof Error ? error.message : String(error));
    }
  }
  if (failures.length > 0) {
    throw new Error(`the release keychain may still be open: ${failures.join("; ")}`);
  }
}

/**
 * Run `work` with the release keychain unlocked and on the user search list,
 * then close it again, however `work` ends. codesign finds an identity only in
 * a keychain on that list (docs/local-code-signing.md), and the keychain is
 * unlocked before it joins so no other program meets it locked.
 */
export async function withReleaseKeychain(password, work, { onList = true } = {}) {
  const keychain = releaseKeychainPath();
  if (!existsSync(keychain)) {
    throw new Error(`no release keychain at ${keychain}; create it first`);
  }
  const interrupted = (signal) => {
    try {
      closeReleaseKeychain(keychain);
    } finally {
      process.exit(signal === "SIGINT" ? 130 : 143);
    }
  };
  const signals = ["SIGINT", "SIGTERM", "SIGHUP"];
  for (const signal of signals) process.once(signal, interrupted);
  let result;
  try {
    unlock(keychain, password);
    if (onList) prependKeychainOnSearchList(keychain);
    result = await work(keychain);
  } catch (error) {
    try {
      closeReleaseKeychain(keychain);
    } catch (closing) {
      error.message = `${error.message}; ${closing.message}`;
    }
    throw error;
  } finally {
    for (const signal of signals) process.removeListener(signal, interrupted);
  }
  closeReleaseKeychain(keychain);
  return result;
}

/**
 * Make the keychain: created under the password, set to lock on sleep and
 * after an idle hour, then closed. `create-keychain` puts a new file on the
 * search list, and closing takes it back off.
 */
export function createReleaseKeychain(password) {
  const keychain = releaseKeychainPath();
  if (existsSync(keychain)) throw new Error(`a release keychain already exists at ${keychain}`);
  if (password === undefined) throw new Error(`${PASSWORD_VARIABLE} is not set`);
  mkdirSync(releaseSigningDir(), { recursive: true, mode: 0o700 });
  try {
    securityOnInput(
      "create-keychain",
      `create-keychain -p ${word(password, "the keychain password")} ${quoted(keychain)}`,
    );
    // Only on a keychain just created: on a locked one this command opens the
    // password dialog (docs/local-code-signing.md).
    security(["set-keychain-settings", "-l", "-u", "-t", String(IDLE_LOCK_SECONDS), keychain]);
    chmodSync(keychain, 0o600);
  } finally {
    if (existsSync(keychain)) closeReleaseKeychain(keychain);
  }
  return keychain;
}

/** The name codesign and electron-builder know the release identity by. */
export function releaseIdentityName({ signer, teamId }) {
  return `Developer ID Application: ${signer} (${teamId})`;
}

/** Each identity `security find-identity <keychain>` lists, once: it prints the valid ones a second time. */
export function parseIdentities(findIdentityOutput) {
  const found = new Map();
  for (const [, sha1, name] of findIdentityOutput.matchAll(/^\s*\d+\) ([0-9A-F]{40}) "(.+?)"/gm)) {
    found.set(sha1, name);
  }
  return [...found].map(([sha1, name]) => ({ sha1, name }));
}

function importIdentity(keychain, password, bundle, bundlePassword, identity) {
  securityOnInput(
    "import",
    `import ${quoted(bundle)} -k ${quoted(keychain)} -f pkcs12 -P ${word(bundlePassword, "the bundle password")} -T /usr/bin/codesign`,
  );
  // Lets Apple's own tools, codesign among them, use the key without a
  // dialog. The lock on the keychain is what guards the key.
  securityOnInput(
    "set-key-partition-list",
    `set-key-partition-list -S apple-tool:,apple:,codesign: -s -k ${word(password, "the keychain password")} ${quoted(keychain)}`,
  );
  const identities = security(["find-identity", "-v", "-p", "codesigning", keychain]);
  if (!identities.includes(`"${identity}"`)) {
    throw new Error(`the release keychain holds no valid "${identity}" after the import`);
  }
}

/** Import a PKCS#12 bundle holding the Developer ID identity into the release keychain. */
export async function importReleaseIdentity({ password, bundle, bundlePassword, identity }) {
  if (password === undefined) throw new Error(`${PASSWORD_VARIABLE} is not set`);
  if (bundlePassword === undefined) throw new Error(`${BUNDLE_PASSWORD_VARIABLE} is not set`);
  await withReleaseKeychain(
    password,
    (keychain) => importIdentity(keychain, password, bundle, bundlePassword, identity),
    { onList: false },
  );
  return identity;
}

/**
 * Move the Developer ID identity out of the keychain it was installed in,
 * normally the login keychain, into the release keychain. macOS asks the
 * person for that keychain's password when the key is exported.
 *
 * `security export` takes every identity a keychain holds, so this refuses a
 * keychain holding any other. The key is deleted from where it was only after
 * the release keychain has signed a file with it: until then a failure leaves
 * the person able to sign as before. The exported bundle lives for this call
 * only, under a password made here that nothing else learns.
 */
export async function moveReleaseIdentity({ password, from, identity }) {
  if (password === undefined) throw new Error(`${PASSWORD_VARIABLE} is not set`);
  const held = parseIdentities(security(["find-identity", from]));
  if (held.length !== 1 || held[0].name !== identity) {
    throw new Error(
      `refusing: ${from} must hold "${identity}" and no other identity, and holds ${held.length === 0 ? "none" : held.map((one) => `"${one.name}"`).join(", ")}`,
    );
  }
  const [{ sha1 }] = held;
  const folder = mkdtempSync(join(tmpdir(), "encephalon-identity-"));
  try {
    const bundle = join(folder, "identity.p12");
    const bundlePassword = randomBytes(24).toString("base64url");
    securityOnInput(
      "export",
      `export -k ${quoted(from)} -t identities -f pkcs12 -P ${bundlePassword} -o ${quoted(bundle)}`,
    );
    await withReleaseKeychain(password, (keychain) => {
      importIdentity(keychain, password, bundle, bundlePassword, identity);
      const signed = join(folder, "signed-by-the-release-keychain");
      writeFileSync(signed, "Encephalon release keychain test signature\n");
      for (const args of [
        ["--sign", sha1, "--keychain", keychain, "--timestamp=none", signed],
        ["--verify", "--strict", signed],
      ]) {
        const result = spawnSync(codesignBin(), args, { encoding: "utf8" });
        if (result.error) throw result.error;
        if (result.status !== 0) {
          throw new Error(`codesign ${args[0]} failed with the release keychain: ${result.stderr.trim()}`);
        }
      }
    });
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
  security(["delete-identity", "-Z", sha1, from]);
  const left = parseIdentities(security(["find-identity", from]));
  if (left.length > 0) throw new Error(`${from} still holds an identity after the move`);
  return sha1;
}

/** A PEM private key from its kept form, whatever line breaks it was kept with. */
export function privateKeyPem(kept) {
  const body = kept
    .replaceAll("\\n", "\n")
    .split(/\r?\n/)
    .filter((line) => !line.includes("-----"))
    .join("")
    .replace(/\s+/g, "");
  if (!/^[A-Za-z0-9+/]+=*$/.test(body)) throw new Error("the notary private key is not base64");
  return `-----BEGIN PRIVATE KEY-----\n${body.match(/.{1,64}/g).join("\n")}\n-----END PRIVATE KEY-----\n`;
}

/**
 * Store the App Store Connect API key as a notarytool profile inside the
 * release keychain. notarytool checks the key with Apple before it saves it.
 * The key file exists only for this call, in a folder of its own that only
 * this user can read.
 */
export async function storeNotaryProfile({ password, keyId, issuer, privateKey }) {
  if (password === undefined) throw new Error(`${PASSWORD_VARIABLE} is not set`);
  if (!keyId || !issuer || !privateKey) throw new Error("the notary key, key ID or issuer is not set");
  return withReleaseKeychain(password, async (keychain) => {
    const folder = mkdtempSync(join(tmpdir(), "encephalon-notary-"));
    try {
      const keyFile = join(folder, "AuthKey.p8");
      writeFileSync(keyFile, privateKeyPem(privateKey), { mode: 0o600 });
      const status = await runProgram(xcrunBin(), [
        "notarytool",
        "store-credentials",
        NOTARY_PROFILE,
        "--key",
        keyFile,
        "--key-id",
        keyId,
        "--issuer",
        issuer,
        "--keychain",
        keychain,
      ]);
      if (status !== 0) throw new Error(`notarytool store-credentials failed (exit ${status})`);
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  });
}

/** notarytool's sign-in arguments: the profile, read from the release keychain. */
export function notaryAuth(keychain = releaseKeychainPath()) {
  return ["--keychain-profile", NOTARY_PROFILE, "--keychain", keychain];
}

/** Run a program to its end with this process's terminal; resolves with its exit status. */
export function runProgram(command, args, { env = process.env, cwd } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { env, cwd, stdio: "inherit" });
    child.on("error", reject);
    child.on("close", (status, signal) => resolve(signal ? 1 : (status ?? 1)));
  });
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const [command, keychain] = process.argv.slice(2);
  if (command !== "drop-from-search-list" || !keychain) {
    console.error("usage: encephalon-release-keychain.mjs drop-from-search-list <keychain-path>");
    process.exit(2);
  }
  try {
    dropFromSearchListUnderLock(keychain);
  } catch (error) {
    console.error(error instanceof Error ? error.message : "drop failed");
    process.exit(1);
  }
}
