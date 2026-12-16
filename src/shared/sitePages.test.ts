import { describe, expect, it } from "vitest";
import { offersPhoneApp } from "./sitePages";

// docs/encephalon/4-conversion-and-interface.md, A10: no build a person installs offers the phone
// app while the phone apps are parked. docs/testing.md, "Tests that need a Mac": Linux runs every
// journey it can, so a test run may ask for the phone panel where the build's switch is off.
describe("whether a run offers the phone app", () => {
  it("offers none where the build's switch is off and the run names no setting", () => {
    expect(offersPhoneApp(false, {}, false)).toBe(false);
  });

  it("offers it to a development or end-to-end run that names the setting as 1", () => {
    expect(offersPhoneApp(false, { INFINITARY_OFFER_PHONE_APP: "1" }, false)).toBe(true);
    expect(offersPhoneApp(false, { INFINITARY_OFFER_PHONE_APP: "0" }, false)).toBe(false);
    expect(offersPhoneApp(false, { INFINITARY_OFFER_PHONE_APP: "" }, false)).toBe(false);
  });

  it("keeps a packaged app to the build's switch, whatever the environment says", () => {
    expect(offersPhoneApp(true, { INFINITARY_OFFER_PHONE_APP: "1" }, false)).toBe(false);
    expect(offersPhoneApp(true, {}, true)).toBe(true);
  });
});
