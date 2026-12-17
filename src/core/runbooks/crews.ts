import { type Crew, crewsFileSchema } from "@shared/crews";
import type { RunbookManifest } from "@shared/runbooks";
import { skillFolders } from "../session/projectResources";
import { folderFiles, type SectionFiles } from "./cardSections";
import { runbookPath } from "./runbookFiles";

/**
 * The special crews a runbook declares in the `crews.json` its manifest names
 * (`crews`), read and checked: a readable file of the crews shape, each id
 * its own, and each playbook a skill the same runbook serves. A problem names
 * the crew and the file, and makes the runbook invalid, so a crew the first
 * mate could pick never names a playbook a crewmate cannot open.
 */
export function readCrews(
  root: string,
  manifest: Pick<RunbookManifest, "crews" | "skills">,
): Crew[] {
  return readCrewsFrom(folderFiles(root), manifest, () =>
    manifest.skills
      ? skillFolders([runbookPath(root, manifest.skills)]).map(({ name }) => name)
      : [],
  );
}

export function readCrewsFrom(
  files: SectionFiles,
  manifest: Pick<RunbookManifest, "crews">,
  skills: () => string[],
): Crew[] {
  if (!manifest.crews) return [];
  // i18n-exempt: names the file in a runbook author's file problem
  const where = `The crews file ${manifest.crews}`;
  let raw: unknown;
  try {
    // i18n-exempt: names the file kind in a runbook author's file problem
    raw = JSON.parse(files.text(manifest.crews, "The crews file"));
  } catch (error) {
    throw new Error(
      `${where} is not readable JSON: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
  const parsed = crewsFileSchema.safeParse(raw);
  if (!parsed.success)
    throw new Error(
      `${where} does not hold crews: ${parsed.error.issues.map((issue) => `${issue.path.join(".") || "file"} ${issue.message}`).join("; ")}`,
    );
  const crews = parsed.data.crews;
  const ids = new Set<string>();
  const served = new Set(skills());
  for (const crew of crews) {
    if (ids.has(crew.id)) throw new Error(`${where} declares the crew ${crew.id} twice.`);
    ids.add(crew.id);
    if (!served.has(crew.playbook))
      throw new Error(
        `${where}: the crew ${crew.id} names the playbook ${crew.playbook}, which is not a skill this runbook serves.`,
      );
  }
  return crews;
}
