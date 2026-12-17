import { describe, expect, it } from "vitest";
import { ACTIONS } from "./actions";
import { deviceInviteLine } from "./deviceInvite";
import { OFFER_PHONE_APP } from "./sitePages";

/**
 * The first mate's device-invite line and its card for a phone, where a run offers the phone app
 * and where it offers none. The ask (ENCE-73): a build that does not offer the phone app raises no
 * Connect your phone card, and its first mate is told that this build pairs no phone
 * (docs/devices.md, "Asking the first mate").
 */

const PHONE_WAY =
  'how "phone": a one-use link whose code they scan inside Infinitary on their phone, which then shows their cards.';
const NO_PHONE =
  'This build has no phone app, so it pairs no phone: when the captain asks to connect one, tell them so, and never pass how "phone", which is refused.';
const REFUSAL =
  "This build has no phone app, so it pairs no phone and offers no card for one. Tell the captain so; a computer can still be added.";

const invite = ACTIONS["device-invite"];

/** The card device-invite offers for this value, as `handoverOffer` asks for it; throws its refusal. */
function offered(value: unknown, here: { platform: string; phoneApp?: boolean }) {
  if (!invite.offer) throw new Error("device-invite offers a card");
  return invite.offer(invite.value.parse(value) as Record<string, unknown>, [], here);
}

describe("the device-invite line for a phone", () => {
  it("says the build pairs no phone where the run offers no phone app, and changes nothing else", () => {
    for (const windows of [false, true]) {
      const offers = deviceInviteLine(windows, true);
      const offersNone = deviceInviteLine(windows, false);
      expect(offers).toContain(PHONE_WAY);
      expect(offers).not.toContain("pairs no phone");
      expect(offersNone).toContain(NO_PHONE);
      expect(offersNone).not.toContain("a one-use link whose code they scan");
      expect(offersNone.replace(NO_PHONE, PHONE_WAY)).toBe(offers);
    }
  });

  it("follows the build's own switch where the home names no run-level offer", () => {
    expect(invite.line).toContain(OFFER_PHONE_APP ? PHONE_WAY : NO_PHONE);
    expect(invite.lineOn?.("darwin")).toContain(OFFER_PHONE_APP ? PHONE_WAY : NO_PHONE);
    expect(invite.lineOn?.("win32")).toContain(OFFER_PHONE_APP ? PHONE_WAY : NO_PHONE);
    expect(invite.lineOn?.("darwin", true)).toContain(PHONE_WAY);
    expect(invite.lineOn?.("win32", false)).toContain(NO_PHONE);
  });
});

describe("the device-invite card for a phone", () => {
  it("is refused in words the first mate can pass on where the run offers no phone app", () => {
    expect(() => offered({ how: "phone" }, { platform: "darwin", phoneApp: false })).toThrow(
      REFUSAL,
    );
    expect(offered({ how: "phone" }, { platform: "darwin", phoneApp: true }).arrival).toEqual({
      phone: true,
    });
  });

  // The rule, from the ask: in a run that offers no phone app, no value the first mate passes
  // gets a card that opens the phone panel, on any system. Every value the line's schema names a
  // choice for is tried: each way, each ability, with and without a name and an address.
  it("opens the phone panel for no value on any system where the run offers no phone app", () => {
    const hows = [undefined, "link", "command", "another-user", "address", "phone"] as const;
    const cans = [undefined, "work", "control"] as const;
    const names = [undefined, "Pocket phone"] as const;
    const addresses = [undefined, "sam@mini.local"] as const;
    const platforms = ["darwin", "win32", "linux"] as const;
    let tried = 0;
    let phoneCards = 0;
    for (const how of hows)
      for (const can of cans)
        for (const name of names)
          for (const address of addresses)
            for (const platform of platforms) {
              const value = {
                ...(how ? { how } : {}),
                ...(can ? { can } : {}),
                ...(name ? { name } : {}),
                ...(address ? { address } : {}),
              };
              const at = JSON.stringify({ value, platform });
              tried += 1;
              for (const here of [{ platform, phoneApp: false }, { platform }]) {
                // The build's own switch decides where the home names nothing.
                if (here.phoneApp === undefined && OFFER_PHONE_APP) continue;
                let arrival: unknown;
                try {
                  arrival = offered(value, here).arrival;
                } catch (refusal) {
                  // A refused phone hears the phone's own reason, whatever else the value named.
                  if (how === "phone") expect((refusal as Error).message, at).toBe(REFUSAL);
                  continue;
                }
                expect(how, at).not.toBe("phone");
                expect(arrival, at).not.toHaveProperty("phone");
              }
              // The same value where the run offers the phone app, so the check is not vacuous.
              if (how === "phone" && !can) {
                expect(offered(value, { platform, phoneApp: true }).arrival, at).toEqual({
                  phone: true,
                });
                phoneCards += 1;
              }
            }
    expect(tried).toBe(216);
    expect(phoneCards).toBe(12);
  });
});
