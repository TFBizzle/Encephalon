export type ScoreCandidate = { provider: string; id: string; maker: string };

/** Candidates arrive in the question walk's cheapest-first order. */
export function scoreCandidate(input: {
  builderMaker: string | undefined;
  signedInMakers: readonly (string | undefined)[];
  candidates: readonly ScoreCandidate[];
}): { model: ScoreCandidate; fallbackReason?: string } | undefined {
  if (!input.builderMaker) return undefined;
  const different = input.candidates.find((candidate) => candidate.maker !== input.builderMaker);
  if (different) return { model: different };
  if (input.signedInMakers.some((maker) => !maker || maker !== input.builderMaker))
    return undefined;
  const same = input.candidates.find((candidate) => candidate.maker === input.builderMaker);
  return same ? { model: same, fallbackReason: "no-other-maker-signed-in" } : undefined;
}
