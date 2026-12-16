import { describe, expect, it } from "vitest";
import { PROMOTE_UPSTREAM } from "../../shared/releaseTracking";
import { StarRead } from "../forge/starRead";
import { openInMemoryDatabase } from "../storage/db";
import { SettingsStore } from "../storage/settingsStore";

/**
 * Encephalon asks nothing for Kun's project (docs/encephalon/4, B9): this
 * build ships with the star ask and the Follow on X line off.
 */
describe("the upstream promotion", () => {
  it("is off in this build", () => {
    expect(PROMOTE_UPSTREAM).toBe(false);
  });

  it("makes no GitHub request to read the star when it is off", async () => {
    const store = new SettingsStore(openInMemoryDatabase());
    let requests = 0;
    const read = new StarRead({
      store,
      promoteUpstream: PROMOTE_UPSTREAM,
      signedIn: () => true,
      get: async () => {
        requests += 1;
        return { status: 204 };
      },
      now: () => Date.UTC(2026, 10, 23),
    });
    expect(await read.read()).toBe("skipped");
    expect(requests).toBe(0);
  });
});
