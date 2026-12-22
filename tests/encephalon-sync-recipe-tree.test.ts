import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { languageGaps, profileProblems, readRecipe } from "../scripts/encephalon/sync-recipe.ts";

/**
 * The recipe's profile and language checks on scratch git repositories, so the grep runs through the git on this
 * machine (docs/encephalon/2-fork-and-workflow.md, "The sync recipe"): a Mac's git reads no \\b, and the clean-tree
 * tests in encephalon-sync-recipe.test.ts pass either way.
 */
const recipe = readRecipe(resolve(__dirname, "..", "scripts/encephalon"));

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
