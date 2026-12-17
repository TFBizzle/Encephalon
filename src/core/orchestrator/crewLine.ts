import type { CrewServing, Runbooks } from "../runbooks/runbooks";
import type { TaskRecord } from "../storage/taskRecords";

/**
 * The one host line a crew's task is briefed with: the crew and the skill
 * that is its playbook, which the crewmate opens before anything else. The
 * host writes it from the record, so a queued row dispatched later reads
 * the crew as it stands then; a crew no runbook declares any more adds none.
 */
export function crewBriefLine(
  runbooks: Pick<Runbooks, "crewsFor"> | undefined,
  record: Pick<TaskRecord, "shape" | "repoId"> | undefined,
  serving: CrewServing,
): string | undefined {
  const id = record?.shape?.crew;
  if (!id) return undefined;
  const crew = runbooks
    ?.crewsFor(record.repoId ?? undefined, serving)
    .find((candidate) => candidate.id === id);
  if (!crew) return undefined;
  // i18n-exempt: served to the crewmate, never shown to a person
  return `Special crew: ${crew.name} (${crew.id}). Open its playbook, the skill ${crew.playbook}, before you start the work.`;
}
