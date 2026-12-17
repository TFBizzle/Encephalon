import { describe, expect, it } from "vitest";
import { type ScoreCandidate, scoreCandidate } from "./scoreRouting";

describe("the approved independent run scorer", () => {
  const claude = { provider: "anthropic-claude", id: "claude-haiku", maker: "anthropic" };
  const gpt = { provider: "openai-codex", id: "gpt-luna", maker: "openai" };
  const grok = { provider: "xai", id: "grok", maker: "xai" };

  it("takes the first different maker in the cheapest-first walk", () => {
    expect(
      scoreCandidate({
        builderMaker: "openai",
        signedInMakers: ["openai", "anthropic", "xai"],
        candidates: [gpt, claude, grok],
      }),
    ).toEqual({ model: claude });
    expect(
      scoreCandidate({
        builderMaker: "openai",
        signedInMakers: ["openai", "anthropic", "xai"],
        candidates: [gpt, grok, claude],
      }),
    ).toEqual({ model: grok });
  });

  it("does not fall back when a signed-in maker is unknown", () => {
    expect(
      scoreCandidate({
        builderMaker: "openai",
        signedInMakers: ["openai", undefined],
        candidates: [gpt],
      }),
    ).toBeUndefined();
    expect(
      scoreCandidate({
        builderMaker: undefined,
        signedInMakers: ["openai", "anthropic"],
        candidates: [gpt, claude],
      }),
    ).toBeUndefined();
  });

  it("uses the builder's maker only when no other maker is signed in", () => {
    for (const signedInMakers of [["openai"], ["openai", "anthropic"]]) {
      const candidates: ScoreCandidate[] = [gpt];
      const result = scoreCandidate({ builderMaker: "openai", signedInMakers, candidates });
      if (signedInMakers.includes("anthropic")) expect(result).toBeUndefined();
      else expect(result).toEqual({ model: gpt, fallbackReason: "no-other-maker-signed-in" });
    }
  });
});
