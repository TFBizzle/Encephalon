import { describe, expect, it } from "vitest";
import identity from "../packaging/release-identity.json" with { type: "json" };
import { signingTeam } from "../scripts/release-signing-team.ts";
import { releaseSource } from "../src/core/update/releaseSource";
import { RELEASE_REQUIREMENT } from "../src/shared/releaseRequirement";

// ENCE-84's build audit, finding L5: nothing failed when a merge of an upstream release changed
// the team whose updates an installed copy takes, or the place it reads updates from. Each value
// here is typed, so moving one is a deliberate edit of this file.
describe("whose releases an installed copy of Encephalon trusts", () => {
  it("takes updates signed by Encephalon's team and no other", () => {
    const teams = [
      ...RELEASE_REQUIREMENT.matchAll(/certificate leaf\[subject\.OU\] = "([^"]+)"/g),
    ].map((match) => match[1]);
    expect(teams).toEqual(["5LX3D99YFX"]);
    expect(RELEASE_REQUIREMENT).toContain('identifier "com.tfbizzle.encephalon"');
  });

  it("signs this version with Encephalon's team", () => {
    expect(signingTeam(identity, null, "stable").team).toBe("5LX3D99YFX");
  });

  it("reads updates and releases from Encephalon's own repository and feed address", () => {
    expect({
      repository: releaseSource.repository,
      downloadBase: releaseSource.downloadBase,
      feedUrl: releaseSource.feedUrl,
      releasesUrl: releaseSource.releasesUrl,
    }).toEqual({
      repository: "TFBizzle/Encephalon",
      downloadBase: "https://updates.encephalon.invalid/",
      feedUrl: "https://updates.encephalon.invalid/feeds/",
      releasesUrl: "https://github.com/TFBizzle/Encephalon/releases",
    });
  });
});
