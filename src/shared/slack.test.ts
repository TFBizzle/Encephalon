import { describe, expect, it } from "vitest";
import { slackManifest } from "./slack";

// Encephalon's ask that what an outside service shows a person names this app, never the official
// Infinitary (docs/encephalon/4-conversion-and-interface.md, section 11, D).
describe("the app Slack makes from the manifest", () => {
  it("carries this app's own name, alone and in its description", () => {
    expect(slackManifest().display_information).toEqual({
      name: "Encephalon",
      description:
        "Lets Encephalon's first mate and crew read and post in Slack as you, each action asking you first.",
    });
  });
});
