import { createHash } from "node:crypto";
import { lstatSync, readFileSync } from "node:fs";
import { type ScoringRubric, scoringRubricSchema } from "@shared/encephalonScoring";
import type { RunbookManifest } from "@shared/runbooks";
import { runbookPath } from "./runbookFiles";

export function readScoringRubric(
  root: string,
  manifest: Pick<RunbookManifest, "scoring">,
): { rubric: ScoringRubric; hash: string } | undefined {
  if (!manifest.scoring) return undefined;
  const path = runbookPath(root, manifest.scoring);
  const stat = lstatSync(path);
  if (!stat.isFile() || stat.isSymbolicLink())
    throw new Error("A scoring rubric must be a plain file.");
  const bytes = readFileSync(path);
  return {
    rubric: scoringRubricSchema.parse(JSON.parse(bytes.toString("utf8"))),
    hash: createHash("sha256").update(bytes).digest("hex"),
  };
}
