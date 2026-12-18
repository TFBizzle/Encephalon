import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Crew } from "@shared/crews";
import { Runbooks } from "../../src/core/runbooks/runbooks";
import { openInMemoryDatabase } from "../../src/core/storage/db";
import { SettingsStore } from "../../src/core/storage/settingsStore";
import { scratchDir } from "./scratchDirs";

/** Two crews a person might keep: one for every project, one only for the `meter` project. */
export const TEST_AND_CI_FIX: Crew = {
  id: "test-and-ci-fix",
  name: "Test and CI fix",
  when: "A failing test or a red check that a change left behind.",
  kind: "fix",
  level: "Normal",
  reasoning: "high",
  model: "openai-codex/gpt-5.5",
  playbook: "ci-fixing",
};
export const METER_TUNING: Crew = {
  id: "meter-tuning",
  name: "Meter tuning",
  when: "Work on the meter's units.",
  project: "meter",
  level: "Hard",
  playbook: "ci-fixing",
};

/**
 * A personal runbook that declares crews in `crews.json` and serves the
 * skill each names as its playbook, read as the app reads a person's own
 * runbooks. `extra` adds files beside it, such as a crew section.
 */
export function crewRunbooks(
  crews: readonly Crew[] = [TEST_AND_CI_FIX, METER_TUNING],
  manifest: Record<string, unknown> = {},
  extra: Record<string, string> = {},
): { books: Runbooks; dir: string } {
  const personal = join(scratchDir("inf-crew-runbooks-"), "runbooks");
  const dir = join(personal, "special-crews");
  mkdirSync(join(dir, "skills", "ci-fixing"), { recursive: true });
  writeFileSync(
    join(dir, "runbook.json"),
    JSON.stringify({
      id: "special-crews",
      name: "Special crews",
      description: "A person's own specialists.",
      author: "You",
      version: "1.0.0",
      skills: "skills",
      crews: "crews.json",
      ...manifest,
    }),
  );
  writeFileSync(join(dir, "crews.json"), JSON.stringify({ crews }));
  writeFileSync(
    join(dir, "skills", "ci-fixing", "SKILL.md"),
    "---\nname: ci-fixing\ndescription: Fix a red check.\n---\nRead the failing log first.\n",
  );
  for (const [file, text] of Object.entries(extra)) {
    mkdirSync(join(dir, file, ".."), { recursive: true });
    writeFileSync(join(dir, file), text);
  }
  const books = new Runbooks(
    scratchDir("inf-no-builtins-"),
    new SettingsStore(openInMemoryDatabase()),
    () => [],
    personal,
  );
  return { books, dir };
}
