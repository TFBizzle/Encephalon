#!/usr/bin/env node
// Encephalon's Mac release on the Mac that signs
// (docs/encephalon/3-infrastructure.md, "Mac signing").
//
//   encephalon-release-mac.mjs setup            (create-keychain, then store-notary-profile)
//   encephalon-release-mac.mjs create-keychain
//   encephalon-release-mac.mjs move-identity [<keychain it is in>]
//   encephalon-release-mac.mjs import-identity <bundle.p12>
//   encephalon-release-mac.mjs store-notary-profile
//   encephalon-release-mac.mjs release <version> [--source <folder>] [--rehearse]
//   encephalon-release-mac.mjs close
//
// The keychain password arrives in ENCEPHALON_RELEASE_KEYCHAIN_PASSWORD; with
// none set, `release` lets `security` ask for it on the terminal. It is taken
// out of the environment before anything else runs, so the build, which runs
// the project's own and its packages' code, never holds it. The build also
// finishes before the keychain opens: only packaging, the signature check and
// notarization run while the key can sign.
//
// `--source` names the checkout to build, so a tagged commit is released with
// this file's version of the steps; it defaults to this file's own checkout.
// `--rehearse` packages with no identity into dist-rehearsal and opens no
// keychain; that package is for reading, never for launching.

import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const self = fileURLToPath(import.meta.url);

/**
 * The checkout whose tooling this run loads. The app's Secrets starts a script
 * named on its command line from a private copy of that one file
 * (docs/secrets.md, "The recipient"), where the files it imports are missing.
 * Such a copy takes them from the folder the command started in, and only when
 * that folder's own copy of this file is the same, so what it loads is the
 * tooling this file was written with.
 */
function findToolingRoot() {
  const beside = resolve(dirname(self), "..");
  if (existsSync(join(beside, "scripts", "encephalon-release-keychain.mjs"))) return beside;
  const started = process.cwd();
  const own = join(started, "scripts", "encephalon-release-mac.mjs");
  if (existsSync(own) && readFileSync(own).equals(readFileSync(self))) return started;
  console.error(
    `refusing: start this from the root of the checkout it comes from; ${started} holds another scripts/encephalon-release-mac.mjs or none`,
  );
  process.exit(1);
}

const toolingRoot = findToolingRoot();
const tooling = (file) => import(pathToFileURL(join(toolingRoot, "scripts", file)).href);
const {
  BUNDLE_PASSWORD_VARIABLE,
  closeReleaseKeychain,
  createReleaseKeychain,
  importReleaseIdentity,
  moveReleaseIdentity,
  notaryAuth,
  PASSWORD_VARIABLE,
  releaseIdentityName,
  runProgram,
  storeNotaryProfile,
  takeSecret,
  withReleaseKeychain,
} = await tooling("encephalon-release-keychain.mjs");
const { notarizationRunner, notarizeArtifact } = await tooling("notarize.ts");

async function step(source, command, args, env = {}) {
  console.log(`\n> ${[command, ...args].join(" ")}`);
  const status = await runProgram(command, args, { cwd: source, env: { ...process.env, ...env } });
  if (status !== 0) throw new Error(`${command} ${args[0]} failed (exit ${status})`);
}

function read(source, command, args) {
  const result = spawnSync(command, args, { cwd: source, encoding: "utf8" });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`${command} ${args[0]} failed: ${result.stderr.trim()}`);
  return `${result.stdout}${result.stderr}`;
}

async function release(password, version, { source, rehearse }) {
  if (!/^\d+\.\d+\.\d+$/.test(version ?? "")) throw new Error("give the version as 1.2.3");
  if (read(source, "git", ["status", "--porcelain"]).trim() !== "") {
    throw new Error(`refusing: ${source} has changes`);
  }
  const identity = JSON.parse(readFileSync(join(source, "packaging/release-identity.json"), "utf8"));
  console.log(`Encephalon ${version} from ${read(source, "git", ["rev-parse", "HEAD"]).trim()}`);

  const node = process.execPath;
  await step(source, node, ["scripts/generate-messages.ts", "--compiled"]);
  await step(source, node, ["scripts/build-tailscale.ts"]);
  await step(
    source,
    node,
    ["--max-old-space-size=4096", "node_modules/electron-vite/bin/electron-vite.js", "build"],
    { ENCEPHALON_WORDS: "1", INFINITARY_RELEASE_VERSION: version },
  );
  await step(source, node, ["scripts/generate-self-source.mjs"]);
  await step(source, node, [
    "scripts/release-notes.ts",
    "generate",
    "--dev",
    "--out",
    "packaging/generated/release-notes.json",
  ]);

  const output = rehearse ? "dist-rehearsal" : "dist";
  const packageArgs = [
    "exec",
    "electron-builder",
    "--mac",
    "dir",
    "--universal",
    "--publish",
    "never",
    `-c.directories.output=${output}`,
    `-c.extraMetadata.version=${version}`,
    `-c.mac.bundleShortVersion=${version}`,
    `-c.mac.bundleVersion=${version}`,
  ];
  const app = join(source, output, "mac-universal", "Encephalon.app");
  rmSync(join(source, output), { recursive: true, force: true });
  if (rehearse) {
    // Only `identity=null` skips signing before any identity lookup
    // (docs/local-code-signing.md).
    await step(source, "pnpm", [...packageArgs, "-c.mac.identity=null"]);
    console.log(`\nREHEARSAL OK: ${app} (unsigned, never launch it)`);
    return;
  }

  await withReleaseKeychain(password, async (keychain) => {
    // CSC_KEYCHAIN keeps electron-builder's identity lookup inside the release
    // keychain, away from every other certificate the person holds.
    await step(source, "pnpm", packageArgs, { CSC_KEYCHAIN: keychain });
    await step(source, "/usr/bin/codesign", ["--verify", "--deep", "--strict", "--verbose=2", app]);
    const signature = read(source, "/usr/bin/codesign", ["-dv", "--verbose=2", app]);
    if (
      !signature.includes(`Authority=${releaseIdentityName(identity)}`) ||
      !signature.includes(`TeamIdentifier=${identity.teamId}`)
    ) {
      throw new Error(`${app} is not signed by ${releaseIdentityName(identity)}`);
    }
    const work = mkdtempSync(join(tmpdir(), "encephalon-notarize-"));
    try {
      const upload = join(work, "notarize.zip");
      await step(source, "/usr/bin/ditto", ["-c", "-k", "--sequesterRsrc", "--keepParent", app, upload]);
      const id = await notarizeArtifact(
        { upload, target: app, journal: join(source, output, "notary.json") },
        {
          run: notarizationRunner(process.env),
          auth: notaryAuth(keychain),
          xcrun: "xcrun",
          uploads: 3,
          waitBudget: Number.POSITIVE_INFINITY,
          recordNetwork: (operation, attempt, result) =>
            console.log(
              `${operation}, attempt ${attempt + 1}, failed: ${(result.stderr || result.stdout || result.error?.message || `status ${result.status}`).trim()}`,
            ),
          now: Date.now,
          pause: (ms) => new Promise((done) => setTimeout(done, ms)),
        },
      );
      console.log(`Notarization accepted as submission ${id} and its ticket validated.`);
    } finally {
      rmSync(work, { recursive: true, force: true });
    }
  });
  // Gatekeeper's own verdict needs no key, so it runs after the keychain closed.
  await step(source, "/usr/sbin/spctl", ["--assess", "--type", "execute", "-vv", app]);
  console.log(`\nRELEASE OK: ${app}`);
}

async function main() {
  if (process.platform !== "darwin") throw new Error("the Mac release runs on a Mac");
  const password = takeSecret(process.env, PASSWORD_VARIABLE);
  const bundlePassword = takeSecret(process.env, BUNDLE_PASSWORD_VARIABLE);
  const notary = {
    keyId: takeSecret(process.env, "NOTARY_KEY_ID"),
    issuer: takeSecret(process.env, "NOTARY_ISSUER_ID"),
    privateKey: takeSecret(process.env, "NOTARY_PRIVATE_KEY"),
  };
  const [command, ...rest] = process.argv.slice(2);
  const identity = releaseIdentityName(
    JSON.parse(readFileSync(join(toolingRoot, "packaging/release-identity.json"), "utf8")),
  );
  switch (command) {
    case "setup":
      console.log(`Created ${createReleaseKeychain(password)}, locked and off the search list.`);
      await storeNotaryProfile({ password, ...notary });
      console.log("The release keychain holds the notary profile.");
      return;
    case "create-keychain":
      console.log(`Created ${createReleaseKeychain(password)}, locked and off the search list.`);
      return;
    case "move-identity": {
      const from = resolve(rest[0] ?? join(homedir(), "Library/Keychains/login.keychain-db"));
      await moveReleaseIdentity({ password, from, identity });
      console.log(`${identity} is in the release keychain and no longer in ${from}.`);
      return;
    }
    case "import-identity": {
      if (!rest[0]) throw new Error("name the PKCS#12 bundle to import");
      await importReleaseIdentity({ password, bundle: resolve(rest[0]), bundlePassword, identity });
      console.log(`The release keychain holds ${identity}.`);
      return;
    }
    case "store-notary-profile":
      await storeNotaryProfile({ password, ...notary });
      console.log("The release keychain holds the notary profile.");
      return;
    case "release": {
      const flags = rest.slice(1);
      const at = flags.indexOf("--source");
      const source = at >= 0 ? resolve(flags[at + 1] ?? "") : toolingRoot;
      await release(password, rest[0], { source, rehearse: flags.includes("--rehearse") });
      return;
    }
    case "close":
      closeReleaseKeychain();
      console.log("The release keychain is locked and off the search list.");
      return;
    default:
      throw new Error(
        "use setup, create-keychain, move-identity, import-identity <bundle.p12>, store-notary-profile, release <version> or close",
      );
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
