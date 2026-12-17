import type { ScoringRubric } from "@shared/encephalonScoring";
import type { QuestionTurnsOptions } from "../session/questionTurns";
import type { SavedScore } from "../storage/scoreLedger";
import { AdaptedDecisionModel, type DecisionModels } from "./decisionModel";
import { askRunScore } from "./runScore";
import type { RunScoreFacts } from "./scoreFacts";
import { scoreMaker } from "./scoreMaker";
import { scoreCandidate } from "./scoreRouting";

export async function scoreQuestion(input: {
  rubric: ScoringRubric;
  rubricHash: string;
  builder: SavedScore["builder"];
  facts: RunScoreFacts;
  signedInMakers: readonly (string | undefined)[];
  models: QuestionTurnsOptions;
  decisions: Pick<DecisionModels, "decideUsing">;
  signal: AbortSignal;
}): Promise<SavedScore | undefined> {
  const builderMaker = scoreMaker(input.builder.provider, input.builder.model);
  const candidates = input.models.availableModels().flatMap((model) => {
    const maker = scoreMaker(model.provider, model.id);
    return maker ? [{ ...model, maker }] : [];
  });
  const selected = scoreCandidate({
    builderMaker,
    signedInMakers: input.signedInMakers,
    candidates,
  });
  if (!selected) return undefined;
  const sameMaker = selected.fallbackReason !== undefined;
  const pool = candidates.filter((model) => (model.maker === builderMaker) === sameMaker);
  const model = new AdaptedDecisionModel({
    ...input.models,
    availableModels: () => pool,
    flagshipAccountId: () => null,
    namedModels: () => [],
    offering: () => "auto",
  });
  return askRunScore({
    rubric: input.rubric,
    rubricHash: input.rubricHash,
    builder: input.builder,
    facts: input.facts,
    ...(selected.fallbackReason ? { fallbackReason: selected.fallbackReason } : {}),
    ask: (state, questions) =>
      input.decisions.decideUsing(
        model,
        { purpose: "run-score", use: "run-score", together: true },
        state,
        questions,
        input.signal,
      ),
  });
}
