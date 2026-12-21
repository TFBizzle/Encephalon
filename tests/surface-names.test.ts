import { describe, expect, it } from "vitest";
import {
  classifyScan,
  hitsIn,
  type LedgerEntry,
  ruleFor,
  scanLine,
  staleRows,
} from "../scripts/encephalon/surface-names";

/** One entry of a list the test built: a missing one is a broken test, not a value to read. */
function at<T>(list: readonly T[], index: number): T {
  const found = list[index];
  if (found === undefined) throw new Error(`no entry at ${index}`);
  return found;
}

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

  it("gives a name its rule's class, and none for a name no rule takes", () => {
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
      const ledgerRow = {
        path: "ios/Infinitary/App.swift",
        family: "code-string",
        name: '"Infinitary.app"',
        count: 1,
      };
      expect(classifyScan(parked, [ledgerRow]).map((row) => row.class)).toEqual(["parked"]);
    });

    it("lists a row that counts more names than the scan finds as stale, and one it covers as not", () => {
      const found = scanLine("src/core/new.ts", line);
      expect(staleRows(found, [entry(1)])).toEqual([]);
      expect(staleRows(found, [entry(2)])).toEqual([entry(2)]);
      expect(staleRows([], [entry(1)])).toEqual([entry(1)]);
    });
  });

  it("takes the parked rule for a port line that is also a history comment, since parked comes first", () => {
    const both = scanLine("ios/Infinitary/Port.swift", "// never Infinitary's 47623");
    expect(both.map((one) => one.hit.family)).toEqual(["port"]);
    expect(ruleFor(at(both, 0).path, at(both, 0).text, at(both, 0).hit)?.class).toBe("parked");
  });

  it("gives a name the first of two rules that both take it, in RULES order", () => {
    // The refs rule (plumbing, by line) comes before the official folder rule (by path).
    const both = scanLine(
      "src/shared/userDataFolders.ts",
      'const ref = "refs/infinitary/practice";',
    );
    expect(both.map((one) => one.hit.family)).toEqual(["data-folder"]);
    expect(ruleFor(at(both, 0).path, at(both, 0).text, at(both, 0).hit)?.class).toBe("plumbing");
    expect(
      classifyScan(both, [
        { path: at(both, 0).path, family: "data-folder", name: "infinitary", count: 1 },
      ]).map((row) => row.class),
    ).toEqual(["plumbing"]);
  });

  /**
   * A bounded check, not a proof: every sequence of up to three names drawn from
   * five lines, under each ledger count 0 to 3 for the first line's file. The
   * lines are the same unruled name in two files (the ledger row covers only
   * the first), and one line each that the parked, official and plumbing rules
   * take. 156 sequences times 4 counts is 624 cases. Each line's expected class
   * is typed here, not read back from the code.
   */
  it("classifies every bounded case: a rule's class, or open only within the ledger's count", () => {
    const ledgered = "src/core/new.ts";
    const app = 'export const APP = "Infinitary.app";';
    const pool = [
      { path: ledgered, text: app, expect: "open-if-covered" },
      { path: "src/core/other.ts", text: app, expect: null },
      { path: "ios/Infinitary/App.swift", text: 'let name = "Infinitary";', expect: "parked" },
      {
        path: "src/shared/userDataFolders.ts",
        text: 'const folder = ["infinitary"];',
        expect: "official",
      },
      {
        path: "src/shared/x.ts",
        text: 'const ref = "refs/infinitary/practice";',
        expect: "plumbing",
      },
    ] as const;
    const sequences: number[][] = [[]];
    for (let length = 1; length <= 3; length++) {
      for (const base of sequences.filter((s) => s.length === length - 1))
        for (let pick = 0; pick < pool.length; pick++) sequences.push([...base, pick]);
    }
    let cases = 0;
    for (const sequence of sequences)
      for (let count = 0; count <= 3; count++) {
        cases += 1;
        const found = sequence.flatMap((pick, index) =>
          scanLine(at(pool, pick).path, at(pool, pick).text, index + 1),
        );
        const entries: LedgerEntry[] = [
          { path: ledgered, family: "code-string", name: '"Infinitary.app"', count },
        ];
        const rows = classifyScan(found, entries);
        expect(rows.length).toBe(sequence.length);
        const sameKey = sequence.filter((p) => at(pool, p).path === ledgered).length;
        expect(staleRows(found, entries).length).toBe(count > sameKey ? 1 : 0);
        sequence.forEach((pick, index) => {
          const expected = at(pool, pick).expect;
          const want =
            expected === "open-if-covered" ? (count >= sameKey ? "open" : null) : expected;
          expect(at(rows, index).class).toBe(want);
        });
      }
    expect(cases).toBe(624);
  });
});
