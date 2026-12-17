import { describe, expect, it } from "vitest";
import { offersPhoneApp, updateFeedHostOf } from "./sitePages";

/** A small seeded generator (mulberry32), so every run tries the same cases. */
function seededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const pickFrom = <T>(next: () => number, items: readonly T[]): T =>
  items[Math.floor(next() * items.length)] as T;

const SEED = 20261216;
const CASES = 2000;

/** The setting's own names, near misses of them, and names an environment holds anyway. */
const NAMES = [
  "INFINITARY_OFFER_PHONE_APP",
  "FM3000_OFFER_PHONE_APP",
  "OFFER_PHONE_APP",
  "INFINITARY_OFFER_PHONE",
  "infinitary_offer_phone_app",
  "INFINITARY_STAND_IN_ADDRESSES",
  "INFINITARY_TICK_PERIOD_MS",
  "ELECTRON_RUN_AS_NODE",
  "PATH",
  "HOME",
] as const;

/** What a person or a script writes for a switch, the one value the setting takes among them. */
const VALUES = ["1", "1", "0", "", " 1", "1 ", "01", "true", "TRUE", "yes", "on", "2", undefined];

/** An environment of up to eight variables, a name sometimes written twice so the later value wins. */
function environment(next: () => number): Record<string, string | undefined> {
  const env: Record<string, string | undefined> = {};
  const count = Math.floor(next() * 9);
  for (let index = 0; index < count; index += 1)
    env[pickFrom(next, NAMES)] = pickFrom(next, VALUES);
  return env;
}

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

  // The rule, from the same two sources: a packaged app offers the phone app exactly when its
  // build's switch is on, whatever its environment holds.
  it(`keeps a packaged app to the build's switch in ${CASES} generated environments`, () => {
    const next = seededRandom(SEED);
    let namedTheSetting = 0;
    for (let index = 0; index < CASES; index += 1) {
      const env = environment(next);
      const build = next() < 0.5;
      if (env.INFINITARY_OFFER_PHONE_APP === "1" || env.FM3000_OFFER_PHONE_APP === "1")
        namedTheSetting += 1;
      expect(offersPhoneApp(true, env, build), JSON.stringify({ env, build })).toBe(build);
    }
    // The generated environments reach the case the rule is about: the setting named as 1.
    expect(namedTheSetting).toBeGreaterThan(CASES / 20);
  });
});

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
