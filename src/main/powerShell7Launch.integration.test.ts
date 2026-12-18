import { spawnSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { join, win32 } from "node:path";
import {
  keepDataFolderPrivate,
  powerShellAccess,
  windowsPowerShell,
} from "@core/storage/ownerOnly";
import { describe, expect, it, vi } from "vitest";
import { scratchDir } from "../../tests/helpers/scratchDirs";
import { readSignature } from "./windowsGitSetup";

// The app started from a PowerShell 7 session, as from Windows Terminal
// running pwsh or a CI step whose shell is pwsh: its module path names
// PowerShell 7's module folders before Windows PowerShell's, and Windows
// PowerShell then finds PowerShell 7's Microsoft.PowerShell.Security for
// Get-Acl and cannot load it. A stand-in for that folder, first in the path,
// makes the same failure on any Windows PC, with PowerShell 7 or without;
// the first case shows it does. Both Windows PowerShell children the app
// starts before its window opens - the data folder's check and Git for
// Windows' signature read - then still answer. Only Windows has either.

const POWERSHELL = windowsPowerShell();

/**
 * A module path as a PowerShell 7 session leaves it: first a
 * Microsoft.PowerShell.Security that names the Security cmdlets and does not
 * load, as PowerShell 7's own build does not in Windows PowerShell, then
 * Windows PowerShell's own modules.
 */
function powerShell7ModulePath(): string {
  const folder = scratchDir("infinitary-powershell-7-modules-");
  const security = join(folder, "Microsoft.PowerShell.Security");
  mkdirSync(security);
  writeFileSync(
    join(security, "Microsoft.PowerShell.Security.psd1"),
    "@{ RootModule = 'Microsoft.PowerShell.Security.psm1'; ModuleVersion = '7.0.0'; FunctionsToExport = @('Get-Acl', 'Get-AuthenticodeSignature') }",
  );
  writeFileSync(
    join(security, "Microsoft.PowerShell.Security.psm1"),
    "throw 'built for PowerShell 7'",
  );
  return [folder, win32.join(win32.dirname(POWERSHELL), "Modules")].join(";");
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
        env: { ...process.env, PSModulePath: powerShell7ModulePath() },
        encoding: "utf8",
      });
      expect(ran.status).toBe(1);
      expect(ran.stdout.trim()).toBe("");
      expect(ran.stderr).toContain(
        "The 'Get-Acl' command was found in the module 'Microsoft.PowerShell.Security', but the module could not be loaded.",
      );
    },
    BUDGET,
  );

  it(
    "keeps the data folder private, reading its list in Windows PowerShell's own modules",
    async () => {
      vi.stubEnv("PSModulePath", powerShell7ModulePath());
      try {
        const dataDir = scratchDir("infinitary-data-");
        const privacy = await keepDataFolderPrivate({
          platform: "win32",
          dataDir,
          env: {},
          tempDir: scratchDir("infinitary-temp-"),
        });
        expect(privacy.refused).toBeNull();
        const answer = await powerShellAccess({ set: [], read: [dataDir] });
        expect(answer.user).toMatch(/^S-1-5-/);
        expect(answer.read).toEqual([
          { path: dataDir, sddl: expect.stringMatching(/^O:S-1-5-/), error: null },
        ]);
      } finally {
        vi.unstubAllEnvs();
      }
    },
    BUDGET,
  );

  it(
    "reads a program's signature for Git for Windows' install in Windows PowerShell's own modules",
    async () => {
      const signature = await readSignature({
        ...process.env,
        PSModulePath: powerShell7ModulePath(),
      })(POWERSHELL);
      expect(signature).toEqual({
        status: "Valid",
        subject: expect.stringContaining("O=Microsoft Corporation"),
      });
    },
    BUDGET,
  );
});
