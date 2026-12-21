import { type ScoringRubric, scoreParts } from "@shared/encephalonScoring";
import { z } from "zod";
import type { AppDatabase } from "./db";
import { prepared } from "./statements";

const modelSchema = z.strictObject({ provider: z.string().min(1), model: z.string().min(1) });
export const savedScoreSchema = z
  .strictObject({
    parts: z.record(z.string(), z.number().int().min(0).max(10)),
    partNames: z.record(z.string(), z.string().min(1)),
    total: z.number().int().min(0).max(10),
    rubricHash: z.string().regex(/^[a-f0-9]{64}$/),
    scorer: modelSchema,
    builder: modelSchema,
    fallbackReason: z.string().min(1).optional(),
  })
  .refine(
    (score) => Object.values(score.parts).reduce((sum, value) => sum + value, 0) === score.total,
  );
export type SavedScore = z.infer<typeof savedScoreSchema>;

export function recordScore(
  db: AppDatabase,
  taskId: string,
  value: SavedScore,
  rubric: ScoringRubric,
): boolean {
  const score = savedScoreSchema.parse(value);
  const checked = scoreParts(rubric, score.parts);
  if (
    !checked ||
    checked.total !== score.total ||
    rubric.parts.some((part) => score.partNames[part.id] !== part.name) ||
    Object.keys(score.partNames).length !== rubric.parts.length
  )
    // i18n-exempt: internal invariant failure, not a person-facing refusal
    throw new Error("Score does not match the rubric.");
  // i18n-exempt: SQL, never shown to a person
  return (
    db
      .prepare(`INSERT INTO decisions (kind, task_id, at, facts_json)
    SELECT 'score', ?, ?, ? WHERE NOT EXISTS
    (SELECT 1 FROM decisions WHERE kind = 'score' AND task_id = ?)`)
      .run(taskId, Date.now(), JSON.stringify(score), taskId).changes === 1
  );
}

/** Each task record's read asks this, so its statement is compiled once (`prepared`). */
export function readScore(db: AppDatabase, taskId: string): SavedScore | undefined {
  // i18n-exempt: SQL, never shown to a person
  const row = prepared(
    db,
    "SELECT facts_json FROM decisions WHERE kind = 'score' AND task_id = ? ORDER BY id LIMIT 1",
  ).get(taskId) as { facts_json: string | null } | undefined;
  if (!row?.facts_json) return undefined;
  try {
    const parsed = savedScoreSchema.safeParse(JSON.parse(row.facts_json));
    return parsed.success ? parsed.data : undefined;
  } catch {
    return undefined;
  }
}
