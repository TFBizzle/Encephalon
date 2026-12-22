import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  addedLines,
  applyPlace,
  languageGaps,
  profileProblems,
  readRecipe,
  renameFile,
  renameLine,
  withImport,
} from "../scripts/encephalon/sync-recipe.ts";
import { CONNECTION_PORT } from "../src/shared/connection";

/**
 * The upstream sync's recipe (docs/encephalon/2-fork-and-workflow.md, "The sync recipe"). Its intent is the
 * task's own: replaying the v0.8.20 merge with the recipe leaves none of the failures CI and review found one
 * round at a time, and the recipe changes only listed places, never a blanket replace. Every line below is a real
 * line of the v0.8.20 release as the merge brought it, with the line the hand fix gave it.
 */
const ROOT = resolve(__dirname, "..");
const recipe = readRecipe(resolve(ROOT, "scripts/encephalon"));

function renamed(path: string, line: string): string {
  return renameLine(recipe, path, line).text;
}

describe("the names the fork changed, on lines a release added", () => {
  it.each([
    [
      "src/core/devices/dnsSd.test.ts",
      '      expect(readFileSync(join(dirname(program), "args"), "utf8")).toContain("-B _infinitary._tcp");',
      '      expect(readFileSync(join(dirname(program), "args"), "utf8")).toContain("-B _encephalon._tcp");',
    ],
    [
      "src/core/devices/nixosFirewall.test.ts",
      '        "table inet filter {\\n  chain input {\\n    tcp dport { 47623 } accept\\n  }\\n}\\n",',
      '        "table inet filter {\\n  chain input {\\n    tcp dport { 47723 } accept\\n  }\\n}\\n",',
    ],
    [
      "src/core/update/macUpdateFailures.test.ts",
      '        "for /Users/sam/Library/Caches/infinitary-updater/pending/update.zip.",',
      '        "for /Users/sam/Library/Caches/encephalon-updater/pending/update.zip.",',
    ],
    [
      "src/core/update/macUpdateFailures.test.ts",
      '    expect(line?.error).toContain("https://releases.example.com/Infinitary-0.8.4-mac.zip?[query]");',
      '    expect(line?.error).toContain("https://releases.example.com/Encephalon-0.8.4-mac.zip?[query]");',
    ],
    [
      "tests/package-check-attempts.test.ts",
      '  const rpm = "/home/runner/work/_temp/linux-packages/infinitary-0.8.20-alpha.219-linux-x86_64.rpm";',
      '  const rpm = "/home/runner/work/_temp/linux-packages/encephalon-0.8.20-alpha.219-linux-x86_64.rpm";',
    ],
    [
      "src/core/crewGroups.test.ts",
      "    expect(unit).toMatch(/^infinitary-task-795ec4ec-[0-9a-f]{8}$/);",
      "    expect(unit).toMatch(/^encephalon-task-795ec4ec-[0-9a-f]{8}$/);",
    ],
    [
      "src/core/crewGroups.test.ts",
      '      "--slice=infinitary-crew-795ec4ec.slice",',
      '      "--slice=encephalon-crew-795ec4ec.slice",',
    ],
    [
      "src/core/policy/policyChangeRecord.test.ts",
      '    "HKEY_LOCAL_MACHINE\\\\SOFTWARE\\\\Policies\\\\Infinitary",',
      '    "HKEY_LOCAL_MACHINE\\\\SOFTWARE\\\\Policies\\\\Encephalon",',
    ],
    [
      "tests/helpers/trialOrders.ts",
      '  writeFileSync(join(copy, "Infinitary.exe"), "new copy\\n");',
      '  writeFileSync(join(copy, "Encephalon.exe"), "new copy\\n");',
    ],
    [
      "src/core/homeMove/startAtLogin.test.ts",
      '    launcher: { executable: "/Applications/Infinitary.app/Contents/MacOS/Infinitary", args: [] },',
      '    launcher: { executable: "/Applications/Encephalon.app/Contents/MacOS/Encephalon", args: [] },',
    ],
  ])("%s: %s", (path, upstream, fork) => {
    expect(renamed(path, upstream)).toBe(fork);
  });

  it("gives the connection port the code's own value", () => {
    const line = renamed("src/core/devices/findHome.test.ts", 'const home = "192.168.1.20:47623";');
    expect(line).toBe(`const home = "192.168.1.20:${CONNECTION_PORT}";`);
  });

  it("makes the git route's refusals and user agent take the app's own name, with the import", () => {
    const file = "src/core/forge/gitEndpoint/gitEndpoint.ts";
    const text = [
      'import { x } from "./x";',
      "      this.refuse(response, 401, \"Infinitary's git route needs the shell's key.\", {",
      '        "www-authenticate": \'Basic realm="Infinitary"\',',
      '          "user-agent": "git/2 (Infinitary)",',
      "      this.refuse(response, 503, `Infinitary has no sign-in to ${host} that serves this task.`);",
    ].join("\n");
    const done = renameFile(recipe, file, text, new Set([2, 3, 4, 5]));
    expect(done.text.split("\n")).toEqual([
      'import { x } from "./x";',
      'import { OWN_APP_NAME } from "@shared/codeNames";',
      "      this.refuse(response, 401, `${OWN_APP_NAME}'s git route needs the shell's key.`, {",
      '        "www-authenticate": `Basic realm="${OWN_APP_NAME}"`,',
      '          "user-agent": `git/2 (${OWN_APP_NAME})`,',
      "      this.refuse(response, 503, `${OWN_APP_NAME} has no sign-in to ${host} that serves this task.`);",
    ]);
  });
});

describe("what the recipe never touches", () => {
  it.each([
    [
      "a plumbing name in a test",
      "src/core/axi/names.test.ts",
      '  expect(name).toBe("infinitary-task-axi");',
    ],
    [
      "a scratch folder named after a plumbing command",
      "src/core/axi/crewCommandTool.integration.test.ts",
      '    const folder = scratchDir("infinitary-crew-command-tool-");',
    ],
    [
      "the official app's name in production code",
      "src/core/axi/crewCommandTool.ts",
      "const NAME = `Infinitary ${x}`;",
    ],
    [
      "a word catalog",
      "src/shared/i18n/messages/pl/shell.json",
      '  "shellName": "Infinitary 47623",',
    ],
    [
      "a docs page",
      "docs-site/src/content/docs/a-computer-with-no-screen.md",
      "port 47623 on _infinitary._tcp",
    ],
    [
      "the phone app",
      "ios/Infinitary/InfinitaryKit/Tests/Fixture.swift",
      "let port = 47623 // Infinitary.exe",
    ],
  ])("%s", (_name, path, line) => {
    expect(renamed(path, line)).toBe(line);
  });

  it("changes only the lines a diff adds", () => {
    const diff = [
      "diff --git a/src/core/devices/findHome.test.ts b/src/core/devices/findHome.test.ts",
      "--- a/src/core/devices/findHome.test.ts",
      "+++ b/src/core/devices/findHome.test.ts",
      "@@ -10,0 +11,2 @@",
      '+const a = "192.168.1.20:47623";',
      '+const b = "192.168.1.30:47623";',
      "@@ -40 +42 @@",
      '-  old("47723");',
      '+  new("47623");',
    ].join("\n");
    const lines = addedLines(diff).get("src/core/devices/findHome.test.ts");
    expect([...(lines ?? [])]).toEqual([11, 12, 42]);
    const text = Array.from({ length: 45 }, (_, i) => `const line${i + 1} = 47623;`).join("\n");
    const done = renameFile(recipe, "src/core/devices/findHome.test.ts", text, lines ?? new Set());
    expect(done.edits.map((edit) => edit.line)).toEqual([11, 12, 42]);
    expect(done.text.split("\n")[9]).toBe("const line10 = 47623;");
  });
});

describe("a listed place in production code", () => {
  const place = recipe.places.find((entry) => entry.id === "awake-hold-name");

  it("takes the app's name from the constant and imports it", () => {
    const upstream = [
      'import type { AwakePower } from "@shared/awake";',
      'import { OWN_COMMAND } from "@shared/codeNames";',
      'const HOLD_WORDS = { app: "Infinitary", reason: "Your crew is working on this computer" };',
    ].join("\n");
    const done = applyPlace(place as NonNullable<typeof place>, upstream);
    expect(done.state).toBe("applied");
    expect(done.text.split("\n")).toEqual([
      'import type { AwakePower } from "@shared/awake";',
      'import { OWN_APP_NAME, OWN_COMMAND } from "@shared/codeNames";',
      'const HOLD_WORDS = { app: OWN_APP_NAME, reason: "Your crew is working on this computer" };',
    ]);
  });

  it("leaves a file the fork already has, and says so when upstream moved the line", () => {
    const fork = 'const HOLD_WORDS = { app: OWN_APP_NAME, reason: "Your crew is working" };';
    expect(applyPlace(place as NonNullable<typeof place>, fork).state).toBe("already");
    expect(
      applyPlace(place as NonNullable<typeof place>, 'const H = { name: "Infinitary" };').state,
    ).toBe("moved");
  });

  it("adds a new import line after the last import when none comes from the names file", () => {
    const text = 'import { a } from "./a";\n\nconst x = 1;';
    expect(withImport(text, "OWN_COMMAND")).toBe(
      'import { a } from "./a";\nimport { OWN_COMMAND } from "@shared/codeNames";\n\nconst x = 1;',
    );
  });
});

describe("recorded data", () => {
  it("keeps the official app's port in a recorded fixture, which the project keeps as history", () => {
    const line = '  "url": "http://127.0.0.1:47623/phone"';
    expect(renameLine(recipe, "tests/fixtures/phone-changes/one.json", line).text).toBe(line);
  });
});

describe("the recipe agrees with the code it mirrors", () => {
  it("names the connection and copy-link ports the code listens on", () => {
    expect(recipe.renames.find((rename) => rename.id === "connection-port")?.replace).toBe(
      `${String(CONNECTION_PORT).slice(0, 4)}$1`,
    );
  });
});

describe("the tree as this repository holds it", () => {
  it("has no switch hard-coded, no folded-in file back and matching profile sections", () => {
    expect(profileProblems(ROOT, recipe)).toEqual([]);
  });

  it("has every message of the English catalog in every language, with the app's own name from its placeholder", () => {
    expect(languageGaps(ROOT, recipe)).toEqual([]);
  });
});

describe("a scratch tree with the failures this check exists to find", () => {
  const folders: string[] = [];
  afterEach(() => {
    for (const folder of folders.splice(0)) rmSync(folder, { recursive: true, force: true });
  });

  function scratch(files: Record<string, string>): string {
    const root = mkdtempSync(join(tmpdir(), "sync-recipe-"));
    folders.push(root);
    execFileSync("git", ["init", "-q"], { cwd: root });
    for (const [path, text] of Object.entries(files)) {
      mkdirSync(dirname(join(root, path)), { recursive: true });
      writeFileSync(join(root, path), text);
    }
    execFileSync("git", ["add", "-A"], { cwd: root });
    return root;
  }
  const profile = (extra = "") =>
    JSON.stringify({
      encephalon: { OFFER_PHONE_APP: false, [extra]: 1 },
      upstream: { OFFER_PHONE_APP: true },
    });

  it("finds a hard-coded switch through the git on this machine", () => {
    const root = scratch({
      [recipe.profile.file]: JSON.stringify({ encephalon: { a: 1 }, upstream: { a: 1 } }),
      "src/x.ts": "export const OFFER_PHONE_APP = true;\n",
      "scripts/y.ts": "const PROMOTE_UPSTREAM: boolean = false\n",
    });
    const found = profileProblems(root, recipe).filter(
      (problem) => problem.what === "a switch is hard-coded",
    );
    expect(found.map((problem) => problem.detail.split(":")[0])).toEqual([
      "scripts/y.ts",
      "src/x.ts",
    ]);
  });

  it("finds a folded-in file that is back and sections that differ", () => {
    const root = scratch({
      [recipe.profile.file]: profile("only_here"),
      [recipe.profile.mustStayDeleted[0] as string]: "{}",
    });
    expect(profileProblems(root, recipe).map((problem) => problem.what)).toEqual([
      "sections differ",
      "a folded-in file is back",
    ]);
  });

  it("finds a message a language lacks, one that lost a placeholder and one the English lacks", () => {
    const messages = (language: string) => `${recipe.languages.root}/${language}/a.json`;
    const root = scratch({
      [messages("en")]: JSON.stringify({
        hello: "Hi {name}",
        many: { plural: "count", one: "{count} of {name}", other: "{count} of {name}" },
      }),
      [messages("pl")]: JSON.stringify({ hello: "Cześć", extra: "x" }),
      [recipe.languages.productName]: JSON.stringify({ reword: {} }),
    });
    expect(languageGaps(root, recipe).map((gap) => `${gap.key}: ${gap.problem}`)).toEqual([
      "hello: fills {} where English fills {name}",
      "many: missing",
      "extra: not in the English catalog; remove it",
    ]);
  });
});
