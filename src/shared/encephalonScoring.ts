import { z } from "zod";

const rubricPartSchema = z.strictObject({
  id: z.string().regex(/^[a-z][a-z0-9-]*$/),
  name: z.string().min(1),
  maximum: z.number().int().min(1).max(10),
  full: z.string().min(1),
  half: z.string().min(1),
  zero: z.string().min(1),
});

export const scoringRubricSchema = z
  .strictObject({ parts: z.array(rubricPartSchema).length(5) })
  .superRefine(({ parts }, context) => {
    if (new Set(parts.map((part) => part.id)).size !== parts.length)
      // i18n-exempt: a runbook author's file problem, reported on admission
      context.addIssue({ code: "custom", message: "Scoring part ids must be unique." });
    if (parts.reduce((sum, part) => sum + part.maximum, 0) !== 10)
      // i18n-exempt: a runbook author's file problem, reported on admission
      context.addIssue({ code: "custom", message: "Scoring maximums must add up to 10." });
  });

export type ScoringRubric = z.infer<typeof scoringRubricSchema>;

export function scoreParts(
  rubric: ScoringRubric,
  values: Readonly<Record<string, unknown>>,
): { parts: Record<string, number>; total: number } | undefined {
  if (Object.keys(values).length !== rubric.parts.length) return undefined;
  const parts: [string, number][] = [];
  let total = 0;
  for (const part of rubric.parts) {
    const value = values[part.id];
    if (
      !Object.hasOwn(values, part.id) ||
      typeof value !== "number" ||
      !Number.isInteger(value) ||
      value < 0 ||
      value > part.maximum
    )
      return undefined;
    parts.push([part.id, value]);
    total += value;
  }
  return { parts: Object.fromEntries(parts), total };
}
