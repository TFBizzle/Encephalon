import { describe, expect, it } from "vitest";
import { scoreMakerUse } from "./scoreRouting";

describe("the approved independent run scorer", () => {
  it("uses another maker's routable model", () => {
    expect(
      scoreMakerUse({
        builderMaker: "openai",
        signedInMakers: ["openai", "anthropic"],
        routableMakers: ["openai", "anthropic"],
      }),
    ).toBe("other");
  });

  it("never falls back to the builder's maker while another maker is signed in but not routable", () => {
    expect(
      scoreMakerUse({
        builderMaker: "openai",
        signedInMakers: ["openai", "anthropic"],
        routableMakers: ["openai"],
      }),
    ).toBeUndefined();
  });

  it("does not fall back when a signed-in maker is unknown or the builder's is", () => {
    expect(
      scoreMakerUse({
        builderMaker: "openai",
        signedInMakers: ["openai", undefined],
        routableMakers: ["openai"],
      }),
    ).toBeUndefined();
    expect(
      scoreMakerUse({
        builderMaker: undefined,
        signedInMakers: ["openai"],
        routableMakers: ["openai"],
      }),
    ).toBeUndefined();
  });

  it("uses the builder's maker only when it is the only one signed in", () => {
    expect(
      scoreMakerUse({
        builderMaker: "openai",
        signedInMakers: ["openai"],
        routableMakers: ["openai"],
      }),
    ).toBe("same");
  });
});
