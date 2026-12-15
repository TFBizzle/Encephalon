import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { APP_IDENTITIES, SPELLINGS, workLabels } from "@shared/codeNames";
import { olderUserDataFolders } from "@shared/userDataFolders";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { dueMove } from "./due";
import { OUR_PROGRAMS, olderRunAgent } from "./takeOver";

/**
 * Encephalon's conversion, step 1 (docs/encephalon/4-conversion-and-interface.md,
 * A1 and A2): Encephalon takes the `inf` identity's values in place and adds no
 * spelling, so the one-time move reaches only Firstmate 3000's folders. The
 * official Infinitary's folder, services and programs stay unreachable to it.
 */
describe("the folder move never reaches the official Infinitary", () => {
  let appData: string;

  beforeEach(() => {
    appData = mkdtempSync(join(tmpdir(), "encephalon-folder-move-"));
  });
  afterEach(() => {
    rmSync(appData, { recursive: true, force: true });
  });

  function keepSavedWork(folder: string) {
    mkdirSync(join(appData, folder), { recursive: true });
    writeFileSync(join(appData, folder, "firstmate.db"), "saved work");
  }

  it("lists only Firstmate 3000's folders as older than Encephalon's", () => {
    expect(olderUserDataFolders("inf", "release")).toEqual(["firstmate-3000"]);
    expect(olderUserDataFolders("inf", "dev")).toEqual(["firstmate-3000-dev"]);
  });

  it("finds nothing to move from a Mac that holds Infinitary's folders and no other", () => {
    keepSavedWork("infinitary");
    keepSavedWork("infinitary-dev");
    expect(dueMove({ appData, spelling: "inf", flavor: "release" })).toBeNull();
    expect(dueMove({ appData, spelling: "inf", flavor: "dev" })).toBeNull();
    expect(readdirSync(appData).sort()).toEqual(["infinitary", "infinitary-dev"]);
  });

  it("still moves Firstmate 3000's folder, into Encephalon's and not Infinitary's", () => {
    keepSavedWork("infinitary");
    keepSavedWork("firstmate-3000");
    expect(dueMove({ appData, spelling: "inf", flavor: "release" })).toEqual({
      from: join(appData, "firstmate-3000"),
      to: join(appData, "encephalon"),
    });
  });

  it("names no program or service label of the official Infinitary to stop", () => {
    expect(OUR_PROGRAMS).toEqual([
      "Firstmate 3000",
      "Firstmate 3000 Dev",
      "Encephalon",
      "Encephalon Dev",
      "encephalon",
      "firstmate-3000",
    ]);
    for (const flavor of ["release", "dev"] as const) {
      expect(workLabels(flavor).some((label) => label.includes("getinfinitary"))).toBe(false);
      const agent = olderRunAgent({
        spelling: "inf",
        flavor,
        platform: "linux",
        homeDir: appData,
        unitsDir: appData,
        dataDir: appData,
      });
      expect(agent?.label).toBe(
        flavor === "dev" ? "com.tfbizzle.encephalon.dev.run" : "com.tfbizzle.encephalon.run",
      );
    }
    expect(SPELLINGS.map((spelling) => APP_IDENTITIES[spelling].bundleId)).toEqual([
      "com.kunchenguid.firstmate3000",
      "com.tfbizzle.encephalon",
    ]);
  });
});
