import { describe, expect, it } from "vitest";
import { releaseSourceFor } from "./releaseSource";

const PAGE = "https://github.com/TFBizzle/Encephalon/releases";

// ENCE-74's goal: Settings, Sharing names an update feed exactly where the update checker reads
// one, so the two take the fact from one rule (`updateFeedHostOf` in src/shared/sitePages.ts).
describe("whether a release source keeps an update feed", () => {
  it("keeps none under the reserved .invalid name, which is where this build's source points", () => {
    expect(
      releaseSourceFor("TFBizzle/Encephalon", "https://updates.encephalon.invalid/", PAGE).hasFeed,
    ).toBe(false);
  });

  it("keeps one at a host that answers", () => {
    expect(
      releaseSourceFor("TFBizzle/Encephalon", "https://updates.encephalon.example/", PAGE).hasFeed,
    ).toBe(true);
  });
});
