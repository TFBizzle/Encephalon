import { spawnSync } from "node:child_process";
import { win32 } from "node:path";
import {
  keepDataFolderPrivate,
  powerShellAccess,
  windowsPowerShell,
} from "@core/storage/ownerOnly";
import { describe, expect, it, vi } from "vitest";
import { scratchDir } from "../../tests/helpers/scratchDirs";
import { readSignature } from "./windowsGitSetup";

// The app started from a PowerShell 7 session, as from Windows Terminal
// running pwsh or a CI step whose shell is pwsh: every program the session
// starts inherits a module path naming PowerShell 7's module folders first,
// and Windows PowerShell then finds PowerShell 7's Microsoft.PowerShell.Security
// for Get-Acl and cannot load it. The first case shows that module path breaks
// Windows PowerShell here; the others, that both Windows PowerShell children the
// app starts before its window opens - the data folder's check and Git for
// Windows' signature read - answer under it as they do outside such a session.
// It needs Windows with PowerShell 7 on the path, as the Windows check's
// machines have.

const POWERSHELL = windowsPowerShell();

/** The module path a PowerShell 7 session hands every program it starts, as PowerShell 7 reads it. */
function powerShell7ModulePath(): string {
  const ran = spawnSync(
    "pwsh",
    ["-NoProfile", "-NonInteractive", "-Command", "[Console]::Out.Write($env:PSModulePath)"],
    { encoding: "utf8" },
  );
  expect(ran.error ?? null).toBeNull();
  expect(ran.status, ran.stderr).toBe(0);
  expect(ran.stdout).toMatch(/\\PowerShell\\7\\Modules(?:;|$)/i);
  return ran.stdout;
}

/**
 * `env` as a program a PowerShell 7 session started holds it. Windows reads a
 * variable's name in any case, so the session's module path replaces every
 * spelling of one already there.
 */
function startedFromPowerShell7(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const kept = Object.entries(env).filter(([name]) => name.toUpperCase() !== "PSMODULEPATH");
  return { ...Object.fromEntries(kept), PSModulePath: powerShell7ModulePath() };
}

describe.runIf(process.platform === "win32")("started from a PowerShell 7 session", () => {
  // A hosted runner's first Windows PowerShell start has taken over five seconds.
  const BUDGET = 60_000;

  it(
    "is a module path where Windows PowerShell cannot load Get-Acl",
    () => {
      // The message alone, as the folder check reads it: PowerShell wraps a whole error record at its width.
      const script = [
        "$ErrorActionPreference = 'Stop'",
        "try { (Get-Acl -LiteralPath $env:SystemRoot).Sddl } catch { [Console]::Error.WriteLine($_.Exception.Message); exit 1 }",
      ].join("\n");
      const ran = spawnSync(POWERSHELL, ["-NoProfile", "-NonInteractive", "-Command", script], {
        env: startedFromPowerShell7(process.env),
        encoding: "utf8",
      });
      expect(ran.status, ran.stdout).toBe(1);
      expect(ran.stderr).toContain(
        "The 'Get-Acl' command was found in the module 'Microsoft.PowerShell.Security', but the module could not be loaded.",
      );
    },
    BUDGET,
  );

  it(
    "judges the data folder as outside a PowerShell 7 session, reading its list in Windows PowerShell's own modules",
    async () => {
      /** A fresh data folder's list and the check's judgement of it, under `modulePath`. */
      const judged = async (modulePath: string) => {
        vi.stubEnv("PSModulePath", modulePath);
        try {
          const dataDir = scratchDir("infinitary-data-");
          const answer = await powerShellAccess({ set: [], read: [dataDir] });
          const privacy = await keepDataFolderPrivate({
            platform: "win32",
            dataDir,
            env: {},
            tempDir: scratchDir("infinitary-temp-"),
          });
          return {
            read: answer.read.map((each) => ({
              listRead: /^O:/.test(each.sddl ?? ""),
              error: each.error,
            })),
            refused: privacy.refused?.why ?? null,
            privateTemp: privacy.temp !== null,
          };
        } finally {
          vi.unstubAllEnvs();
        }
      };
      const outside = await judged(win32.join(win32.dirname(POWERSHELL), "Modules"));
      const fromPowerShell7 = await judged(powerShell7ModulePath());
      expect(fromPowerShell7.read).toEqual([{ listRead: true, error: null }]);
      expect(fromPowerShell7.refused).not.toBe("unread");
      // Compared with the judgement outside a session rather than expected to keep the folder: the
      // Windows check's hosted machine signs in as Windows' built-in Administrator, whose folders
      // the check refuses whatever the module path.
      expect(fromPowerShell7).toEqual(outside);
    },
    BUDGET,
  );

  it(
    "reads a program's signature for Git for Windows' install in Windows PowerShell's own modules",
    async () => {
      const signature = await readSignature(startedFromPowerShell7(process.env))(POWERSHELL);
      expect(signature).toEqual({
        status: "Valid",
        subject: expect.stringContaining("O=Microsoft Corporation"),
      });
    },
    BUDGET,
  );
});
