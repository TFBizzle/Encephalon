import { askWithCrew } from "@shared/crewStart";
import type { Crew } from "@shared/crews";
import type { WorkShapeAsk } from "@shared/routingPolicy";
import { NOTHING_SPAWNED } from "../pi/crewTools";
import { TaskGraphRefusal } from "../tasks/taskGraph";

/**
 * `input` with its shape ask's crew applied (the one hook a start or a
 * filing calls), where the crews are the on runbooks' for `repoId`, the
 * repository the work lands in as placement resolved it. A crew no runbook
 * declares for it is refused before anything exists: a start throws a plain
 * error, a filing the task graph's refusal.
 */
export function crewedInput<T extends { shape?: WorkShapeAsk }>(
  host: { runbooks?: { crewsFor(project?: string): readonly Crew[] } },
  input: T,
  kind: "start" | "filing",
  repoId: string | null,
): T {
  if (!input.shape?.crew) return input;
  const applied = askWithCrew(
    input.shape,
    repoId ?? undefined,
    (id) => host.runbooks?.crewsFor(id) ?? [],
  );
  if ("refused" in applied) {
    // i18n-exempt: served to the first mate's tool, never shown to a person
    const words = `${kind === "start" ? NOTHING_SPAWNED : "Nothing was filed."} ${applied.refused}`;
    throw kind === "start" ? new Error(words) : new TaskGraphRefusal(words);
  }
  return { ...input, shape: applied.ask };
}
