import { describe, expect, it, vi } from "vitest";
import {
  ENCEPHALON_PROFILE,
  profileFor,
  profileOfProcess,
  runIsPackaged,
  UPSTREAM_PROFILE,
} from "./encephalonProfile";

/**
 * The captain's rule (ENCE-15, applied to switches): only the app's own build says Encephalon, so a
 * packaged app reads Encephalon's values and ignores every setting, and a development or test run
 * reads upstream's only when one test-only setting names them (docs/encephalon/2-fork-and-workflow.md,
 * "The profile").
 */

describe("every Encephalon switch in a packaged-mode run", () => {
  // Intent: "Add one Encephalon test that checks every switch is off in a packaged-mode run."
  // Fixture: the real profile file, under each way a run can ask for upstream's values.
  it("is off whether or not the run asks for upstream's values", () => {
    for (const asksForUpstream of [false, true]) {
      const profile = profileFor({ packaged: true, asksForUpstream });
      expect(profile, `asks for upstream: ${asksForUpstream}`).toEqual({
        name: "encephalon",
        offerPhoneApp: false,
        linkUpstreamSite: false,
        promoteUpstream: false,
        offerMoveFromFirstmate: false,
        runbooksStartingOff: ["feedback", "from-firstmate"],
        tapChannels: [],
        oldCaskChannels: [],
      });
    }
  });

  // The environment a packaged app could carry, named every way a person or a script might name upstream.
  it("is off in a process whose executable is the app's own, even when its environment names upstream", () => {
    for (const env of [
      { INFINITARY_PROFILE: "upstream" },
      { INFINITARY_PROFILE: "upstream", INFINITARY_OFFER_PHONE_APP: "1" },
    ])
      for (const execPath of [
        "/Applications/Encephalon.app/Contents/MacOS/Encephalon",
        "C:\\Users\\a\\AppData\\Local\\Programs\\encephalon\\Encephalon.exe",
        "/opt/encephalon/encephalon",
      ])
        expect(profileOfProcess(execPath, env), `${execPath} ${JSON.stringify(env)}`).toBe(
          ENCEPHALON_PROFILE,
        );
  });

  it("is upstream's in a development run whose environment names upstream, and Encephalon's when it names nothing", () => {
    const electron = "/repo/node_modules/electron/dist/Electron.app/Contents/MacOS/Electron";
    expect(profileOfProcess(electron, { INFINITARY_PROFILE: "upstream" })).toBe(UPSTREAM_PROFILE);
    expect(profileOfProcess("/usr/local/bin/node", { INFINITARY_PROFILE: "upstream" })).toBe(
      UPSTREAM_PROFILE,
    );
    expect(profileOfProcess(electron, {})).toBe(ENCEPHALON_PROFILE);
    expect(profileOfProcess(electron, { INFINITARY_PROFILE: "encephalon" })).toBe(
      ENCEPHALON_PROFILE,
    );
  });
});

describe("every switch that reads the profile, in a run that reads Encephalon's values", () => {
  // Intent: "Add one Encephalon test that checks every switch is off in a packaged-mode run." The
  // run's tests read upstream's values by default, so each switch's module loads again under
  // Encephalon's, which is what a packaged app reads.
  it("is off in every module that holds one", async () => {
    vi.stubEnv("INFINITARY_PROFILE", "encephalon");
    vi.resetModules();
    try {
      const sitePages = await import("./sitePages");
      const releaseTracking = await import("./releaseTracking");
      const welcome = await import("./welcome");
      expect({
        OFFER_PHONE_APP: sitePages.OFFER_PHONE_APP,
        LINK_UPSTREAM_SITE: sitePages.LINK_UPSTREAM_SITE,
        PROMOTE_UPSTREAM: releaseTracking.PROMOTE_UPSTREAM,
        OFFER_MOVE_FROM_FIRSTMATE: welcome.OFFER_MOVE_FROM_FIRSTMATE,
      }).toEqual({
        OFFER_PHONE_APP: false,
        LINK_UPSTREAM_SITE: false,
        PROMOTE_UPSTREAM: false,
        OFFER_MOVE_FROM_FIRSTMATE: false,
      });
    } finally {
      vi.unstubAllEnvs();
      vi.resetModules();
    }
  });
});

describe("the profile a development or test run reads", () => {
  it("is upstream's only for a run that is not packaged and asks for it", () => {
    expect(profileFor({ packaged: false, asksForUpstream: true })).toBe(UPSTREAM_PROFILE);
    expect(profileFor({ packaged: false, asksForUpstream: false })).toBe(ENCEPHALON_PROFILE);
    expect(profileFor({ packaged: true, asksForUpstream: true })).toBe(ENCEPHALON_PROFILE);
  });

  it("is upstream's own values: every switch on, both taps listing both channels, no runbook held off", () => {
    expect(UPSTREAM_PROFILE).toEqual({
      name: "upstream",
      offerPhoneApp: true,
      linkUpstreamSite: true,
      promoteUpstream: true,
      offerMoveFromFirstmate: true,
      runbooksStartingOff: [],
      tapChannels: ["alpha", "stable"],
      oldCaskChannels: ["alpha", "stable"],
    });
  });

  it("is read by every test of this repository, which runs upstream's values by default", () => {
    expect(process.env.INFINITARY_PROFILE).toBe("upstream");
  });
});

describe("telling the app's own build from a development or test run by its executable", () => {
  it("takes electron and node, with or without .exe and in any folder, for a run that is not packaged", () => {
    for (const path of [
      "/repo/node_modules/electron/dist/Electron.app/Contents/MacOS/Electron",
      "C:\\repo\\node_modules\\electron\\dist\\electron.exe",
      "/usr/local/bin/node",
      "node",
    ])
      expect(runIsPackaged(path), path).toBe(false);
  });

  it("takes every other name, and none at all, for the app's own build", () => {
    for (const path of [
      "/Applications/Encephalon.app/Contents/MacOS/Encephalon",
      "C:\\Users\\a\\AppData\\Local\\Programs\\encephalon\\Encephalon.exe",
      "/opt/encephalon/encephalon",
      "/opt/node-tools/encephalon-node",
      "",
      undefined,
    ])
      expect(runIsPackaged(path), String(path)).toBe(true);
  });
});
