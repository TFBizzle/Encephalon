import { describe, expect, it } from "vitest";
import {
  classifyScan,
  hitsIn,
  type LedgerEntry,
  ruleFor,
  scanLine,
} from "../scripts/encephalon/surface-names";

/**
 * The surface-name ledger (ENCE-346 part 1, the captain's brief: a check shaped
 * like upstream's old-names.ts that fails on any unclassified Infinitary name).
 * The lines below are the removed lines of the three hand fixes after v0.8.19
 * (7ac50bfa37, ca7d27eb3d, 218cc2117a), which the check must have caught.
 */
describe("the surface-name ledger", () => {
  const names = (path: string, line: string) =>
    hitsIn(path, line).map(({ family, name }) => `${family} ${name}`);

  it("names the surfaces the v0.8.19 fixes restored", () => {
    expect(
      names(
        "src/core/devices/computerUpdateTrial.test.ts",
        'const moved = join(at.dataDir, "app", "Infinitary.app");',
      ),
    ).toEqual(['code-string "Infinitary.app"']);
    expect(
      names(
        "src/core/update/homeUpdate.test.ts",
        'const LINE = "sudo /opt/infinitary/resources/updater/infinitary-allow-updates on";',
      ),
    ).toEqual(["file-name /opt/infinitary"]);
    expect(
      names(
        "src/core/devices/packageKeptCopy.test.ts",
        'const world = { kept: join(at.dataDir, "app", "infinitary.AppImage") };',
      ),
    ).toEqual(["file-name infinitary.AppImage"]);
    expect(
      names(
        "src/core/update/rootUpdater.program.test.ts",
        'argv: ["infinitary-update", channel, given],',
      ),
    ).toEqual(["file-name infinitary-update"]);
    expect(
      names(
        "src/core/update/rootUpdater.program.test.ts",
        "expect(answer.out).toContain(`infinitary:installed=${want.installs}`);",
      ),
    ).toEqual(["updater-token infinitary:installed="]);
    expect(
      names(
        "src/core/update/rootUpdater.program.test.ts",
        '"https://elsewhere.invalid/releases/v0.8.21/infinitary-0.8.21-linux-amd64.deb",',
      ),
    ).toEqual(["file-name infinitary-0"]);
    expect(
      names(
        "src/core/personal/panelBuildTools.test.ts",
        'app: bundle("Infinitary\'s own copy", "Infinitary"),',
      ),
    ).toEqual(['code-string "Infinitary\'s own copy"', 'code-string "Infinitary"']);
    expect(
      names(
        "src/core/update/homeUpdate.test.ts",
        'const work = join(at.appData, "infinitary", "work");',
      ),
    ).toEqual(["data-folder infinitary"]);
  });

  it("names the other families by their own spelling", () => {
    expect(
      names(
        "src/shared/sitePages.ts",
        'export const PRIVACY = "https://getinfinitary.com/privacy/";',
      ),
    ).toEqual(["host getinfinitary.com"]);
    expect(names("android/app/build.gradle", 'applicationId "com.getinfinitary.app"')).toEqual([
      "bundle-id com.getinfinitary.app",
    ]);
    expect(names("src/shared/connection.ts", "export const PORT = 47623;")).toEqual(["port 47623"]);
    expect(names("src/core/devices/announce.ts", 'const service = "_infinitary._tcp";')).toEqual([
      "service _infinitary._tcp",
    ]);
    expect(names("docs/x.md", "User-Agent: Infinitary/<version>")).toEqual([
      "user-agent Infinitary/<",
    ]);
  });

  it("keeps a code string out of Markdown and out of a word catalog", () => {
    expect(names("docs/helper.md", '"Infinitary"')).toEqual([]);
    expect(names("src/shared/i18n/messages/en/card.json", '"Infinitary"')).toEqual([]);
    expect(names("docs/helper.md", "the host getinfinitary.com")).toEqual([
      "host getinfinitary.com",
    ]);
  });

  it("takes the first rule that matches, and none for a name no rule takes", () => {
    const code = { family: "code-string", name: '"Infinitary"', at: 0 };
    expect(ruleFor("ios/Infinitary/App.swift", '"Infinitary"', code)?.class).toBe("parked");
    expect(
      ruleFor("src/shared/userDataFolders.ts", 'export const X = ["infinitary"];', {
        family: "data-folder",
        name: "infinitary",
        at: 0,
      })?.class,
    ).toBe("official");
    expect(ruleFor("src/core/new.ts", '"Infinitary"', code)).toBeNull();
  });

  describe("the ledger's count", () => {
    const entry = (count: number): LedgerEntry => ({
      path: "src/core/new.ts",
      family: "code-string",
      name: '"Infinitary.app"',
      count,
    });
    const line = 'export const APP = "Infinitary.app";';

    it("fails a new name no ledger entry covers", () => {
      expect(classifyScan(scanLine("src/core/new.ts", line), []).map((row) => row.class)).toEqual([
        null,
      ]);
    });

    it("classifies a name the ledger counts as open, and leaves a rise past its count unclassified", () => {
      expect(
        classifyScan(scanLine("src/core/new.ts", line), [entry(1)]).map((row) => row.class),
      ).toEqual(["open"]);
      const twice = [
        ...scanLine("src/core/new.ts", line, 1),
        ...scanLine("src/core/new.ts", line, 2),
      ];
      expect(classifyScan(twice, [entry(1)]).map((row) => row.class)).toEqual([null, null]);
    });

    it("classifies by a rule before it reads the ledger", () => {
      const parked = scanLine("ios/Infinitary/App.swift", '"Infinitary.app"');
      expect(classifyScan(parked, []).map((row) => row.class)).toEqual(["parked"]);
    });
  });
});
