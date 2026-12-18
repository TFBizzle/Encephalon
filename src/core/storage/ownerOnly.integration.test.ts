import { describe, expect, it } from "vitest";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import {
  keepDataFolderPrivate,
  ownerOnlyVerdict,
  powerShellAccess,
  readAccessList,
} from "./ownerOnly";

// The data folder's check against Windows itself, as whichever account the machine signs in as.
// The Windows check's hosted build machine signs in as Windows' built-in Administrator, whose
// folders Windows writes as owned by LA, one of its two-letter names, rather than by its number.
// It needs Windows; it writes only throwaway folders in the account's temporary folder.

describe.runIf(process.platform === "win32")("the data folder on this Windows account", () => {
  // A hosted runner's first Windows PowerShell start has taken over five seconds.
  const BUDGET = 60_000;

  it(
    "keeps a fresh data folder to this account alone",
    async () => {
      const dataDir = scratchDir("infinitary-data-");
      const first = await powerShellAccess({ set: [], read: [dataDir] });
      const privacy = await keepDataFolderPrivate({
        platform: "win32",
        dataDir,
        env: {},
        tempDir: scratchDir("infinitary-temp-"),
      });
      // The account and the list the check judged, so a refusal says what it read.
      expect(privacy.refused, `${first.user} ${first.read[0]?.sddl}`).toBeNull();
      const after = await powerShellAccess({ set: [], read: [dataDir] });
      const sddl = after.read[0]?.sddl ?? "";
      expect(ownerOnlyVerdict(readAccessList(sddl), after.user), sddl).toBe("owner-only");
    },
    BUDGET,
  );
});
