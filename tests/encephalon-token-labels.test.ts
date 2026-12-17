import { expect, it } from "vitest";
import { CHANGE_REQUEST_HOSTS } from "../src/shared/forgeKinds";

it("suggests the Encephalon name without changing token destinations or scopes (ENCE-129)", () => {
  expect(CHANGE_REQUEST_HOSTS.github.keyPage("git.example.com")).toBe(
    "https://git.example.com/settings/tokens/new?scopes=repo,workflow,read:org&description=Encephalon",
  );
  expect(CHANGE_REQUEST_HOSTS.gitlab.keyPage("git.example.com")).toBe(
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
    const github = new URL(CHANGE_REQUEST_HOSTS.github.keyPage(host));
    const gitlab = new URL(CHANGE_REQUEST_HOSTS.gitlab.keyPage(host));
    expect(github.host).toBe(host);
    expect(github.pathname).toBe("/settings/tokens/new");
    expect(github.searchParams.get("scopes")).toBe("repo,workflow,read:org");
    expect(gitlab.host).toBe(host);
    expect(gitlab.pathname).toBe("/-/user_settings/personal_access_tokens");
    expect(gitlab.searchParams.get("scopes")).toBe("api");
  }
});
