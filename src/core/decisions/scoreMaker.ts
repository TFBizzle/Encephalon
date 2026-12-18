import { CLAUDE_PROVIDER_ID, CODEX_PROVIDER_ID } from "@shared/providers";

// Only first-party catalogs and published owner namespaces identify a maker without guessing a display name.
const firstParty: Readonly<Record<string, string>> = {
  [CLAUDE_PROVIDER_ID]: "anthropic",
  [CODEX_PROVIDER_ID]: "openai",
  xai: "xai",
};
const openRouterOwners: Readonly<Record<string, string>> = {
  anthropic: "anthropic",
  openai: "openai",
  "x-ai": "xai",
  google: "google",
  "meta-llama": "meta",
  meta: "meta",
  mistralai: "mistral",
  deepseek: "deepseek",
};

export function scoreMaker(provider: string, modelId: string): string | undefined {
  if (Object.hasOwn(firstParty, provider)) return firstParty[provider];
  if (provider !== "openrouter") return undefined;
  const slash = modelId.indexOf("/");
  if (slash < 1) return undefined;
  const owner = modelId.slice(0, slash).replace(/^~/u, "");
  return Object.hasOwn(openRouterOwners, owner) ? openRouterOwners[owner] : undefined;
}
