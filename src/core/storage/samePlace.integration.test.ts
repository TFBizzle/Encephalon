import { spawnSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import { hostEnv } from "../hostEnv";
import { powerShellAccess, windowsPowerShell } from "./ownerOnly";
import { sameAccount } from "./sameAccount";
import { realPath, samePlace } from "./samePlace";

// ENCE-346 part p-samefolder: the checks against Windows itself. GitHub's hosted Windows names
// its temporary folder C:\Users\RUNNER~1\... (ENCE-333) and signs in as the built-in
// Administrator, which a list writes as LA (ENCE-337). It needs Windows and writes only
// throwaway folders in the account's temporary folder.

describe.runIf(process.platform === "win32")("a folder and an account on this Windows PC", () => {
  // A hosted runner's first Windows PowerShell start has taken over five seconds.
  const BUDGET = 60_000;

  function shortPath(folder: string): string {
    const ran = spawnSync(
      windowsPowerShell(),
      [
        "-NoProfile",
        "-NonInteractive",
        "-Command",
        "[Console]::Out.Write((New-Object -ComObject Scripting.FileSystemObject).GetFolder($env:FOLDER).ShortPath)",
      ],
      { env: hostEnv({ FOLDER: folder }), encoding: "utf8" },
    );
    if (ran.status !== 0)
      throw new Error(`Windows read no short name for ${folder}: ${ran.stderr}`);
    return ran.stdout;
  }

  it(
    "is one place when named by its 8.3 short name",
    () => {
      const parent = realPath(scratchDir("infinitary-short-name-place-"));
      const long = join(parent, "Meter");
      mkdirSync(long);
      const short = join(shortPath(parent), "Meter");
      expect(short, `Windows keeps no 8.3 short name along ${parent}`).not.toBe(long);
      expect(samePlace(short, long)).toBe(true);
      expect(samePlace(short, join(parent, "Other"))).toBe(false);
    },
    BUDGET,
  );

  it("is one place when named in other letter case", () => {
    const parent = realPath(scratchDir("infinitary-letter-case-place-"));
    mkdirSync(join(parent, "Meter"));
    expect(samePlace(join(parent, "METER"), join(parent, "meter"))).toBe(true);
  });

  it(
    "is this account when a list writes it as Windows does and the other writes its number",
    async () => {
      const answer = await powerShellAccess({ set: [], read: [] });
      expect(sameAccount(answer.userWritten, answer.user, answer)).toBe(true);
      expect(sameAccount(answer.userWritten.toLowerCase(), answer.user.toUpperCase(), answer)).toBe(
        true,
      );
      expect(sameAccount(answer.userWritten, "S-1-5-18", answer)).toBe(false);
    },
    BUDGET,
  );
});
