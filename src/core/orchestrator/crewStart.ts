import { askWithCrew } from "@shared/crewStart";
import type { Crew } from "@shared/crews";
import type { WorkShapeAsk } from "@shared/routingPolicy";
import { NOTHING_SPAWNED } from "../pi/crewTools";
import { TaskGraphRefusal } from "../tasks/taskGraph";

/**
 * A start's or a filing's shape ask with its crew applied, where the crews
 * are the on runbooks' for the project the work lands in. A crew no runbook
 * declares for it throws the refusal, words led by `prefix`, before anything
 * exists.
 */
export function crewedShape(
  host: {
    runbooks?: { crewsFor(project?: string): readonly Crew[] };
    tasks: { resolve(ref: string): { repoId?: string | null } | undefined };
  },
  input: { repoId?: string; parent?: string; shape?: WorkShapeAsk },
  prefix: string,
  refuse: (words: string) => Error,
): WorkShapeAsk | undefined {
  if (!input.shape?.crew) return input.shape;
  const project =
    input.repoId ??
    (input.parent ? host.tasks.resolve(input.parent)?.repoId : undefined) ??
    undefined;
  const applied = askWithCrew(input.shape, project, (id) => host.runbooks?.crewsFor(id) ?? []);
  if ("refused" in applied) throw refuse(`${prefix} ${applied.refused}`);
  return applied.ask;
}

/**
 * `input` with its shape's crew applied (the one hook a start or a filing
 * calls), refusing as `kind` does: a start throws a plain error, a filing the
 * task graph's refusal.
 */
export function crewedInput<T extends { repoId?: string; parent?: string; shape?: WorkShapeAsk }>(
  host: Parameters<typeof crewedShape>[0],
  input: T,
  kind: "start" | "filing",
): T {
  if (!input.shape?.crew) return input;
  // i18n-exempt: served to the first mate's tool, never shown to a person
  const prefix = kind === "start" ? NOTHING_SPAWNED : "Nothing was filed.";
  const shape = crewedShape(host, input, prefix, (words) =>
    kind === "start" ? new Error(words) : new TaskGraphRefusal(words),
  );
  return { ...input, shape };
}
