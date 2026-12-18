/**
 * Special crews as a runbook declares them (docs/special-crews.md, "Where
 * crews live"): the crews.json its manifest names is checked when read, a
 * crew is on for the project it names or every project, and a crew section
 * is served only to work that started with the crew it names.
 */
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import type { RunbookFacts } from "@shared/runbooks";
import { describe, expect, it } from "vitest";
import { crewRunbooks, METER_TUNING, TEST_AND_CI_FIX } from "../../../tests/helpers/crewRunbook";
import { readCrews } from "./crews";

const facts: RunbookFacts = {
  kind: "fix",
  place: "project",
  delivery: "direct-pr",
  care: "standard",
  backend: "pi",
  project: "meter",
};

describe("a runbook's crews.json", () => {
  it("reads each crew it declares", () => {
    const { dir } = crewRunbooks();
    expect(readCrews(dir, { crews: "crews.json", skills: "skills" })).toEqual([
      TEST_AND_CI_FIX,
      METER_TUNING,
    ]);
  });

  it.each([
    [
      "a crew declared twice",
      [TEST_AND_CI_FIX, TEST_AND_CI_FIX],
      "declares the crew test-and-ci-fix twice",
    ],
    [
      "a playbook no skill of the runbook serves",
      [{ ...TEST_AND_CI_FIX, playbook: "unwritten" }],
      "names the playbook unwritten, which is not a skill this runbook serves",
    ],
    [
      "a level that is not Hard, Normal or Simple",
      [{ ...TEST_AND_CI_FIX, level: "Medium" }],
      "does not hold crews",
    ],
    [
      "a preferred model with no provider",
      [{ ...TEST_AND_CI_FIX, model: "gpt-5.5" }],
      "does not hold crews",
    ],
  ])("refuses %s, naming the file", (_name, crews, words) => {
    const { dir } = crewRunbooks(crews as never);
    expect(() => readCrews(dir, { crews: "crews.json", skills: "skills" })).toThrow(words);
    expect(() => readCrews(dir, { crews: "crews.json", skills: "skills" })).toThrow("crews.json");
  });

  it("refuses a file that is not there and one that is not JSON", () => {
    const { dir } = crewRunbooks();
    expect(() => readCrews(dir, { crews: "missing.json", skills: "skills" })).toThrow(
      "is not readable JSON",
    );
    writeFileSync(join(dir, "crews.json"), "{ not json");
    expect(() => readCrews(dir, { crews: "crews.json", skills: "skills" })).toThrow(
      "is not readable JSON",
    );
  });

  it("reads none when the manifest names no file", () => {
    expect(readCrews("/nowhere", {})).toEqual([]);
  });
});

describe("the crews on for a project", () => {
  it("lists a crew for every project everywhere and a project's own crew only there", () => {
    const { books } = crewRunbooks();
    const ids = (project?: string) => books.crewsFor(project).map((crew) => crew.id);
    expect(ids("meter")).toEqual(["test-and-ci-fix", "meter-tuning"]);
    expect(ids("gauge")).toEqual(["test-and-ci-fix"]);
    expect(ids(undefined)).toEqual(["test-and-ci-fix"]);
    expect(books.crewsFor("gauge")[0]?.runbook).toBe("special-crews");
  });

  it("lists none for a runbook that is off, and none from a file that cannot be read", () => {
    const { books, dir } = crewRunbooks();
    books.set("special-crews", false);
    expect(books.crewsFor("meter")).toEqual([]);
    books.set("special-crews", true);
    writeFileSync(join(dir, "crews.json"), "{ not json");
    expect(books.crewsFor("meter")).toEqual([]);
  });

  it("marks a runbook with a bad crews.json invalid when it is read", () => {
    const { books } = crewRunbooks([{ ...TEST_AND_CI_FIX, playbook: "unwritten" }] as never);
    const listed = books.list().find((book) => book.source === "personal");
    expect(listed).toMatchObject({ enabled: false, error: expect.stringContaining("unwritten") });
    expect(books.crewsFor("meter")).toEqual([]);
  });
});

describe("a crew section's crew selector", () => {
  const sections = {
    "all.md": "Everyone reads this.",
    "ci.md": "Only the CI crew reads this.",
  };
  const { books } = crewRunbooks(
    undefined,
    {
      crew: [{ file: "all.md" }, { file: "ci.md", when: { crew: ["test-and-ci-fix"] } }],
    },
    sections,
  );

  it("serves a crew's section to work that started with the crew", () => {
    expect(books.crewSections({ ...facts, crew: "test-and-ci-fix" })).toEqual([
      sections["all.md"],
      sections["ci.md"],
    ]);
  });

  it("holds it back from another crew's work and from work with no crew", () => {
    expect(books.crewSections({ ...facts, crew: "meter-tuning" })).toEqual([sections["all.md"]]);
    expect(books.crewSections(facts)).toEqual([sections["all.md"]]);
  });
});
