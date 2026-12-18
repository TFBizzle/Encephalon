import { describe, expect, it } from "vitest";
import { scoreMaker } from "./scoreMaker";

describe("independent scorer maker identities", () => {
  it("joins first-party and OpenRouter offerings from the same maker", () => {
    expect(scoreMaker("anthropic-claude", "claude-sonnet-4-6")).toBe("anthropic");
    expect(scoreMaker("openrouter", "anthropic/claude-sonnet-4.6")).toBe("anthropic");
    expect(scoreMaker("openai-codex", "gpt-5.3-codex")).toBe("openai");
    expect(scoreMaker("openrouter", "openai/gpt-5.3-codex")).toBe("openai");
    expect(scoreMaker("xai", "grok-4")).toBe("xai");
    expect(scoreMaker("openrouter", "x-ai/grok-4")).toBe("xai");
  });

  it("does not mistake an aggregator or unrecognized owner for a maker", () => {
    expect(scoreMaker("github-copilot", "claude-sonnet-4.6")).toBeUndefined();
    expect(scoreMaker("openrouter", "custom/model")).toBeUndefined();
    expect(scoreMaker("openrouter", "model-with-no-owner")).toBeUndefined();
  });
});
