import { CREW_LEVELS, type Crew, unknownCrewRefusal } from "./crews";
import type { WorkShape, WorkShapeAsk } from "./routingPolicy";

/** The crews a start may pick from: those on for its project. */
export type CrewLookup = (project: string | undefined) => readonly Crew[];

type CrewFields = Pick<WorkShape, "crew" | "intelligence" | "override_reasoning" | "review_model">;

/**
 * What a crew gives the work it starts: its level as the intelligence the
 * first mate asked for, its reasoning, and its preferred model as the
 * preference a review's pick rides (`review_model`), which routing tries first
 * and never waits for. The first mate's own level and reasoning win over the
 * crew's.
 */
export function crewApplied(crew: Crew, asked: Partial<CrewFields>): CrewFields {
  const reasoning = asked.override_reasoning ?? crew.reasoning;
  const model = crew.model ?? asked.review_model;
  return {
    crew: crew.id,
    intelligence: asked.intelligence ?? CREW_LEVELS[crew.level],
    ...(reasoning ? { override_reasoning: reasoning } : {}),
    ...(model ? { review_model: model } : {}),
  };
}

/** A start's, or a filing's, shape ask with its crew applied, or the refusal naming the crews that exist. */
export function askWithCrew(
  ask: WorkShapeAsk | undefined,
  project: string | undefined,
  crews: CrewLookup,
): { ask: WorkShapeAsk | undefined } | { refused: string } {
  if (!ask?.crew) return { ask };
  const id = ask.crew.trim();
  if (!id) {
    const { crew: _blank, ...rest } = ask;
    return { ask: rest };
  }
  const on = crews(project);
  const crew = on.find((candidate) => candidate.id === id);
  if (!crew) return { refused: unknownCrewRefusal(id, on) };
  return { ask: { ...ask, ...crewApplied(crew, ask) } };
}

/**
 * An open task's shape moved to another crew, or off its crew when `id` is
 * empty. A level, reasoning or model that still reads as the earlier crew's
 * own follows the change; one the first mate named differently stays.
 */
export function shapeWithCrew(
  shape: WorkShape,
  id: string,
  project: string | undefined,
  crews: CrewLookup,
): { shape: WorkShape } | { refused: string } {
  const on = crews(project);
  const previous = shape.crew ? on.find((crew) => crew.id === shape.crew) : undefined;
  const next = id ? on.find((crew) => crew.id === id) : undefined;
  if (id && !next) return { refused: unknownCrewRefusal(id, on) };
  const { crew: _old, ...rest } = shape;
  const own = {
    ...rest,
    ...(previous && rest.intelligence === CREW_LEVELS[previous.level]
      ? { intelligence: undefined }
      : {}),
    ...(previous?.reasoning && rest.override_reasoning === previous.reasoning
      ? { override_reasoning: undefined }
      : {}),
    ...(previous?.model && rest.review_model === previous.model ? { review_model: undefined } : {}),
  };
  const cleaned = Object.fromEntries(
    Object.entries(own).filter(([, value]) => value !== undefined),
  ) as WorkShape;
  if (!next) return { shape: cleaned };
  return { shape: { ...cleaned, ...crewApplied(next, cleaned) } };
}
