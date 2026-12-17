#!/usr/bin/env node
// app-runtime-version.mjs - the version an Infinitary app reports about
// itself (docs/alpha.md "The signed channel workflow"). An alpha carries its
// logical version X.Y.Z-alpha.N in its packaged package.json and only the
// numeric core X.Y.Z in its two bundle-version fields, so the bundle's
// Info.plist cannot say which version runs; this asks the app.
//
// usage: app-runtime-version.mjs <executable> [its first arguments]
//
// It starts the app as `<app> work version`, which answers Electron's
// `app.getVersion()` with no window and ends, under a throwaway home, so it
// never opens this account's saved work; then it prints the version. A
// release's own window cannot be asked from outside: a packaged Mac app
// refuses Chromium's debugging port (docs/architecture.md, "Only its own
// code"). Plain Node: the release gates run it on the signing runner,
// against the signed app, with nothing installed for it.

import { spawnSync } from "node:child_process";
import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const PROBE_SECONDS = 45;

const [executable, ...first] = process.argv.slice(2);
if (!executable) {
  console.error("usage: app-runtime-version.mjs <executable> [its first arguments]");
  process.exit(2);
}

const home = realpathSync(mkdtempSync(join(tmpdir(), "infinitary-version-check-")));
let answer;
try {
  answer = spawnSync(executable, [...first, "work", "version"], {
    // CFFIXED_USER_HOME is what Electron's appData follows on macOS, XDG_CONFIG_HOME on Linux.
    env: { ...process.env, HOME: home, CFFIXED_USER_HOME: home, XDG_CONFIG_HOME: join(home, ".config") },
    encoding: "utf8",
    timeout: PROBE_SECONDS * 1000,
    killSignal: "SIGKILL",
  });
} finally {
  rmSync(home, { recursive: true, force: true });
}
const version = /^Infinitary (\S+) · contract /m.exec(answer.stdout ?? "")?.[1];
if (answer.status !== 0 || !version) {
  const why = answer.error?.message ?? `it ended with ${answer.signal ?? answer.status}`;
  console.error(`app-runtime-version: no version (${why}): ${answer.stdout ?? ""}${answer.stderr ?? ""}`);
  process.exit(1);
}
process.stdout.write(`${version}\n`);
