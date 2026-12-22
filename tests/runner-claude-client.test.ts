import { chmodSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { resetClaudeClientCache, resolveClaudeExecutable } from "../src/core/claude/claudeCli";
import { holdRunnerClaudeClient } from "./helpers/runnerClaudeClient";
import { scratchDir } from "./helpers/scratchDirs";

// The ask: no unit or integration test can start the Claude client installed
// on the computer running it, guarded once for the whole run
// (docs/claude-client.md, "In tests"). This worker inherits the run's
// environment from tests/helpers/vitestGlobalSetup.ts.

/** A home where the native installer put a client, and a PATH that holds only that folder. */
function installedClient(): { home: string; path: string; client: string } {
  const home = scratchDir("infinitary-installed-claude-");
  const bin = join(home, ".local", "bin");
  mkdirSync(bin, { recursive: true });
  const client = join(bin, process.platform === "win32" ? "claude.exe" : "claude");
  writeFileSync(client, "#!/bin/sh\nexit 0\n");
  chmodSync(client, 0o755);
  return { home, path: bin, client };
}

/** A client a run names, outside every folder the resolver searches. */
function namedClient(): string {
  const client = join(scratchDir("infinitary-named-claude-"), "claude");
  writeFileSync(client, "#!/bin/sh\nexit 0\n");
  chmodSync(client, 0o755);
  return client;
}

describe("a test run's Claude client", () => {
  it("is never the client this computer has installed", () => {
    const installed = installedClient();
    // A client found before would be read back as found, whatever the run names.
    resetClaudeClientCache();
    expect(
      resolveClaudeExecutable({ ...process.env, HOME: installed.home, PATH: installed.path }),
    ).not.toBe(installed.client);
  });

  it("is none when the run names none, though one is installed", () => {
    const installed = installedClient();
    const env: NodeJS.ProcessEnv = { HOME: installed.home, PATH: installed.path };
    holdRunnerClaudeClient(scratchDir("infinitary-run-root-"), env);
    resetClaudeClientCache();
    expect(resolveClaudeExecutable(env)).toBeUndefined();
  });

  it("is none when the run names a blank one, which the resolver would read as unset", () => {
    const installed = installedClient();
    const env: NodeJS.ProcessEnv = {
      HOME: installed.home,
      PATH: installed.path,
      INFINITARY_CLAUDE_CLI: " ",
    };
    holdRunnerClaudeClient(scratchDir("infinitary-run-root-"), env);
    resetClaudeClientCache();
    expect(resolveClaudeExecutable(env)).toBeUndefined();
  });

  it("is the one the run names, under either of its names", () => {
    const installed = installedClient();
    for (const name of ["INFINITARY_CLAUDE_CLI", "FM3000_CLAUDE_CLI"]) {
      const named = namedClient();
      const env: NodeJS.ProcessEnv = { HOME: installed.home, PATH: installed.path, [name]: named };
      holdRunnerClaudeClient(scratchDir("infinitary-run-root-"), env);
      resetClaudeClientCache();
      expect(resolveClaudeExecutable(env), name).toBe(named);
    }
  });
});
