import type { DecisionAnswer, DecisionQuestion } from "@shared/decisions";
import { type ScoringRubric, scoreParts } from "@shared/encephalonScoring";
import type { SavedScore } from "../storage/scoreLedger";
import { type RunScoreFacts, scoreFacts } from "./scoreFacts";

export function scoreQuestions(rubric: ScoringRubric): Record<string, DecisionQuestion> {
  return Object.fromEntries(
    rubric.parts.map((part) => [
      part.id,
      {
        type: "choice" as const,
        version: "run-score-1",
        // i18n-exempt: instruction to the scoring model, never shown to a person
        instructions: `Score ${part.name} from zero to ${part.maximum} using the supplied record facts.`,
        criteria: Object.fromEntries([
          ...Array.from({ length: part.maximum + 1 }, (_, value) => [
            String(value),
            value === 0 ? part.zero : value === part.maximum ? part.full : part.half,
          ]),
          // i18n-exempt: option served to the scoring model
          ["unclear", "The record does not support a score."],
        ]),
        abstain: "unclear",
      },
    ]),
  );
}

export async function askRunScore(input: {
  rubric: ScoringRubric;
  rubricHash: string;
  builder: SavedScore["builder"];
  facts: RunScoreFacts;
  fallbackReason?: string;
  ask: (
    state: ReturnType<typeof scoreFacts>,
    questions: Record<string, DecisionQuestion>,
  ) => Promise<Record<string, DecisionAnswer>>;
}): Promise<SavedScore | undefined> {
  const answers = await input.ask(scoreFacts(input.facts), scoreQuestions(input.rubric));
  const sources = new Set(input.rubric.parts.map((part) => answers[part.id]?.source));
  if (sources.size !== 1) return undefined;
  const source = [...sources][0];
  if (!source || !source.includes("/")) return undefined;
  const values: Record<string, number> = {};
  for (const part of input.rubric.parts) {
    const answer = answers[part.id];
    if (!answer || answer.outcome !== "answered" || !/^(?:0|[1-9][0-9]*)$/.test(answer.value))
      return undefined;
    values[part.id] = Number(answer.value);
  }
  const checked = scoreParts(input.rubric, values);
  if (!checked) return undefined;
  const slash = source.indexOf("/");
  return {
    ...checked,
    partNames: Object.fromEntries(input.rubric.parts.map((part) => [part.id, part.name])),
    rubricHash: input.rubricHash,
    scorer: { provider: source.slice(0, slash), model: source.slice(slash + 1) },
    builder: input.builder,
    ...(input.fallbackReason ? { fallbackReason: input.fallbackReason } : {}),
  };
}
