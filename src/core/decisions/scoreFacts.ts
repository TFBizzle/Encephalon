import type { DecisionState } from "@shared/decisions";

export type RunScoreFacts = {
  closeReason: string;
  corrections: number | null;
  freshTries: number | null;
  escalations: number | null;
  reviewVerdicts: string | null;
  reviewRounds: number | null;
  checkRepairRounds: number | null;
  workingMs: number | null;
  medianWorkingMs: number | null;
  lessons: string | null;
};

const disallowed = /cost|tokens?|model[\s_-]*size/iu;

/** A lesson is arbitrary report text, so omit it when it names excluded spending facts. */
export function scoreFacts(input: RunScoreFacts): DecisionState {
  return {
    facts: {
      closeReason: disallowed.test(input.closeReason) ? null : input.closeReason,
      corrections: input.corrections,
      freshTries: input.freshTries,
      escalations: input.escalations,
      reviewVerdicts:
        input.reviewVerdicts && !disallowed.test(input.reviewVerdicts)
          ? input.reviewVerdicts
          : null,
      reviewRounds: input.reviewRounds,
      checkRepairRounds: input.checkRepairRounds,
      workingMs: input.workingMs,
      medianWorkingMs: input.medianWorkingMs,
      lessons:
        input.lessons && !disallowed.test(input.lessons) ? input.lessons.slice(0, 4000) : null,
    },
  };
}
