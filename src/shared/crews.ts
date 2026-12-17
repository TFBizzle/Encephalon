import { z } from "zod";
import { reasoningChoiceSchema } from "./modelSlots";
import { workKindSchema } from "./routingPolicy";

/**
 * A special crew (docs/special-crews.md): a team of specialists a runbook
 * declares in its `crews.json`. The app applies a crew's level, reasoning and
 * preferred model when work starts with it; which crew fits stays the first
 * mate's judgment.
 */

/** The levels a person reads, and the intelligence bucket each routes at. */
export const CREW_LEVELS = { Hard: "high", Normal: "medium", Simple: "low" } as const;
export type CrewLevel = keyof typeof CREW_LEVELS;

const crewId = z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);

export const crewSchema = z.strictObject({
  id: crewId,
  name: z.string().min(1),
  /** Words for the first mate: when this crew fits the work. */
  when: z.string().min(1),
  /** The project key the crew is on for; absent is every project. */
  project: z.string().min(1).optional(),
  /** The kind of work the crew is for, shown to the first mate as a hint. */
  kind: workKindSchema.exclude(["review"]).optional(),
  // i18n-exempt: the level names are keys of a runbook file, the same words its author types
  level: z.enum(["Hard", "Normal", "Simple"]),
  reasoning: reasoningChoiceSchema.optional(),
  /** `provider/model`, a preference that routing tries first and never waits for. */
  model: z
    .string()
    .regex(/^[^/\s]+\/\S+$/)
    .optional(),
  /** The name of a skill folder in the same runbook's skills. */
  playbook: z.string().regex(/^[a-zA-Z0-9_-]+$/),
});
export type Crew = z.infer<typeof crewSchema>;

export const crewsFileSchema = z.strictObject({ crews: z.array(crewSchema) });

/** A crew with the runbook that declares it, as the host lists it. */
export type DeclaredCrew = Crew & { runbook: string };

/** What the start tools answer for a crew id no on runbook declares for the project. */
export function unknownCrewRefusal(id: string, existing: readonly Pick<Crew, "id">[]): string {
  // i18n-exempt: served to the first mate's tool, never shown to a person
  return `No crew "${id}" is on for this project. Crews: ${existing.length > 0 ? existing.map((crew) => crew.id).join(", ") : "none"}. The same call without crew starts the work without one.`;
}

/** The line that lets the first mate choose among crews: id, name, when and level. */
export function crewLine(crew: Crew): string {
  // i18n-exempt: served to the first mate, a model, never shown
  return `${crew.id} (${crew.name}, ${crew.level}${crew.kind ? `, ${crew.kind}` : ""}): ${crew.when}`;
}

/** What the `crew` parameter of the start and filing tools means, said once for all three. */
// i18n-exempt: a tool parameter's description, served to the first mate
export const CREW_PARAM_DESCRIPTION =
  "A special crew's id, from app_state read crews.on, when the work fits what that crew is for. The app then sets the crew's level and reasoning unless you name your own, prefers the crew's model without ever waiting for it, and tells the crewmate to open the crew's playbook first. Omit it when no crew fits.";
