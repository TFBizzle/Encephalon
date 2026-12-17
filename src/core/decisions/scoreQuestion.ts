import type { ScoringRubric } from "@shared/encephalonScoring";
import type { QuestionTurnsOptions } from "../session/questionTurns";
import type { SavedScore } from "../storage/scoreLedger";
import { AdaptedDecisionModel, type DecisionModels } from "./decisionModel";
import { askRunScore } from "./runScore";
import type { RunScoreFacts } from "./scoreFacts";
import { scoreMaker } from "./scoreMaker";
import { SAME_MAKER_REASON, scoreMakerUse } from "./scoreRouting";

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
  const use = scoreMakerUse({
    builderMaker,
    signedInMakers: input.signedInMakers,
    routableMakers: candidates.map((model) => model.maker),
  });
  if (!use) return undefined;
  const pool = candidates.filter((model) => (model.maker === builderMaker) === (use === "same"));
  const model = new AdaptedDecisionModel({
    ...input.models,
    availableModels: () => pool,
    namedModels: () => [],
    offering: () => "auto",
  });
  return askRunScore({
    rubric: input.rubric,
    rubricHash: input.rubricHash,
    builder: input.builder,
    facts: input.facts,
    ...(use === "same" ? { fallbackReason: SAME_MAKER_REASON } : {}),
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
