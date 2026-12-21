import { describe, expect, it } from "vitest";
import { updateFeedHostOf } from "./sitePages";

// ENCE-74's goal: Settings, Sharing says an update check reaches this build's own feed and no one
// else. docs/encephalon/3-infrastructure.md, "no automatic update feed while private": the release
// source names a host under the reserved .invalid name until a feed exists.
describe("the host a release source's update feed answers from", () => {
  it("is the download address's host", () => {
    expect(updateFeedHostOf("https://updates.encephalon.example/")).toBe(
      "updates.encephalon.example",
    );
  });

  it("is none under the reserved .invalid name, where nothing answers", () => {
    expect(updateFeedHostOf("https://updates.encephalon.invalid/")).toBeNull();
    expect(updateFeedHostOf("https://UPDATES.Encephalon.INVALID/")).toBeNull();
  });

  it("is a host whose name only holds the word invalid, since that host answers", () => {
    expect(updateFeedHostOf("https://invalid.encephalon.example/")).toBe(
      "invalid.encephalon.example",
    );
  });
});
