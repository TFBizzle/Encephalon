import { spawnSync } from "node:child_process";
import {
  chmodSync,
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

/**
 * The Mac release under the app's Secrets. The intent is the upstream sync
 * rule's Build it step (.infinitary/rules/upstream-sync.md), whose command
 * runs `node scripts/encephalon-release-mac.mjs release ...` through
 * `infinitary-secrets-axi inject` from the root of a checkout. Secrets starts
 * a script named on its command line from a read-only private copy of that
 * one file, in a folder of its own, with the command's folder as its working
 * folder (docs/secrets.md, "The recipient"), so the copy finds none of the
 * files beside it in the checkout.
 */

const checkout = resolve(__dirname, "..");
const script = join(checkout, "scripts", "encephalon-release-mac.mjs");

let scratch: string;

beforeEach(() => {
  scratch = mkdtempSync(join(tmpdir(), "encephalon-release-mac-"));
});

afterEach(() => {
  rmSync(scratch, { recursive: true, force: true });
});

/** Start the script as Secrets does: a lone read-only copy, run in `folder`, with no keychain password. */
function runCopy(folder: string, args: string[]) {
  const copy = join(scratch, "inputs", "1", "encephalon-release-mac.mjs");
  mkdirSync(dirname(copy), { recursive: true });
  copyFileSync(script, copy);
  chmodSync(copy, 0o400);
  const env = { ...process.env };
  delete env.ENCEPHALON_RELEASE_KEYCHAIN_PASSWORD;
  return spawnSync(process.execPath, [copy, ...args], { cwd: folder, env, encoding: "utf8" });
}

describe("the release script started from a private copy", () => {
  it("runs with the tooling of the checkout it was started in", () => {
    const result = runCopy(checkout, ["release", "1.2"]);
    // The first refusal past loading the tooling: the platform off a Mac, the version on one.
    const refusal =
      process.platform === "darwin" ? "give the version as 1.2.3" : "the Mac release runs on a Mac";
    expect(result.stderr.trim()).toBe(refusal);
    expect(result.status).toBe(1);
  });

  it("refuses in a checkout whose release script is another version", () => {
    const other = join(scratch, "other");
    mkdirSync(join(other, "scripts"), { recursive: true });
    writeFileSync(
      join(other, "scripts", "encephalon-release-mac.mjs"),
      `${readFileSync(script, "utf8")}\n// a later edit\n`,
    );
    const result = runCopy(other, ["release", "1.2.3"]);
    expect(result.stderr.trim()).toBe(
      `refusing: start this from the root of the checkout it comes from; ${realpathSync(other)} holds another scripts/encephalon-release-mac.mjs or none`,
    );
    expect(result.status).toBe(1);
  });
});
