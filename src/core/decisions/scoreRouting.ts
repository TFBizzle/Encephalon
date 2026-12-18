export const SAME_MAKER_REASON = "no-other-maker-signed-in";

/**
 * Whose models may score: "other" when a routable model's maker differs from
 * the builder's, "same" only when every signed-in model (routable or not) is
 * the builder's own maker, and nobody when any signed-in maker is unknown.
 */
export function scoreMakerUse(input: {
  builderMaker: string | undefined;
  signedInMakers: readonly (string | undefined)[];
  routableMakers: readonly string[];
}): "other" | "same" | undefined {
  if (!input.builderMaker) return undefined;
  if (input.routableMakers.some((maker) => maker !== input.builderMaker)) return "other";
  const only = input.signedInMakers.every((maker) => maker === input.builderMaker);
  return only && input.routableMakers.length > 0 ? "same" : undefined;
}
