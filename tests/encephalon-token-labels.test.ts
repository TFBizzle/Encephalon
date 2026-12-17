import { expect, it } from "vitest";
import { forgeKeyPage } from "../src/shared/forges";

it("suggests the Encephalon name without changing token destinations or scopes (ENCE-129)", () => {
  expect(forgeKeyPage("github", "git.example.com")).toBe(
    "https://git.example.com/settings/tokens/new?scopes=repo,workflow,read:org&description=Encephalon",
  );
  expect(forgeKeyPage("gitlab", "git.example.com")).toBe(
    "https://git.example.com/-/user_settings/personal_access_tokens?name=Encephalon&scopes=api",
  );
});

it("keeps each server and token scope in suggested links (ENCE-129)", () => {
  let seed = 129;
  const next = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed;
  };
  for (let i = 0; i < 2000; i++) {
    const port = i % 2 === 0 ? `:${1024 + (next() % 60000)}` : "";
    const host = `git-${next().toString(36)}.team-${next().toString(36)}.example.com${port}`;
    const github = new URL(forgeKeyPage("github", host));
    const gitlab = new URL(forgeKeyPage("gitlab", host));
    expect(github.host).toBe(host);
    expect(github.pathname).toBe("/settings/tokens/new");
    expect(github.searchParams.get("scopes")).toBe("repo,workflow,read:org");
    expect(gitlab.host).toBe(host);
    expect(gitlab.pathname).toBe("/-/user_settings/personal_access_tokens");
    expect(gitlab.searchParams.get("scopes")).toBe("api");
  }
});
