import { expect, test } from "@playwright/test";
import { NO_PHONE_APP_REFUSAL } from "@shared/deviceInvite";
import { ENCEPHALON_PROFILE } from "@shared/encephalonProfile";
import { phoneOffer } from "@shared/phoneInviteOffer";
import { chooseWhereFirstMateLives } from "./firstLaunch";
import { handoverCard } from "./handoverCards";
import { askFirstmate } from "./lastTurn";
import { launchApp } from "./launch";
import { APP_CATALOG_PROMPT_MARKER } from "./mockProvider";
import { latestServedTurn } from "./providerRequest";
import { expectNoCard } from "./stack";
import { commandSearch, pressWindowKey } from "./windowKeys";

/**
 * Multi-machine support in an installed build (docs/devices.md): the same
 * Devices, + A phone included, first-launch joining and device cards a
 * development run offers, through the real core, shell, preload and renderer
 * with the installed flag. No link is made here: an installed build listens
 * on this Mac's own network, which a test never does (devices-links.spec.ts
 * and view.spec.ts make and use links on loopback).
 */

test("an installed build offers joining at its first launch, Settings -> Devices and its command", async () => {
  const app = await launchApp({ packaged: true });
  try {
    const { page } = app;
    await expect(page.locator('[data-first-run-gate="open"]')).toBeVisible();
    await chooseWhereFirstMateLives(page, "running");
    await expect(page.getByRole("button", { name: "Paste its link", exact: false })).toBeVisible();
    await page.getByRole("button", { name: "Settings", exact: true }).click();
    await page.getByRole("tab", { name: "Devices", exact: true }).click();
    await expect(page.locator('[data-device-add="mac"]')).toBeVisible();
    await pressWindowKey(app.app, "k", ["meta"]);
    const search = commandSearch(page);
    await expect(search.dialog).toBeVisible();
    await expect(search.row("devices.try-again")).toHaveCount(1);
    await page.keyboard.press("Escape");
    // The listed command means the build's answer has arrived, with + A phone
    // offered where the build offers the phone app (the captain's "Show it now,
    // as you chose for TestFlight", INF-279) and no phone row where it offers none
    // (docs/encephalon/4-conversion-and-interface.md, A10).
    await expect(page.locator('[data-device-add="user"]')).toBeVisible();
    await expect(page.locator('[data-device-add="phone"]')).toHaveCount(
      ENCEPHALON_PROFILE.offerPhoneApp ? 1 : 0,
    );
  } finally {
    await app.close();
  }
});

test("asking an installed Firstmate to connect a Mac offers its card", async () => {
  const app = await launchApp({ packaged: true, withMockProvider: true });
  try {
    const { page } = app;
    // The ask ends on the first mate's answer, never on the character looking idle,
    // which it does before the turn starts.
    await askFirstmate(
      page,
      APP_CATALOG_PROMPT_MARKER +
        JSON.stringify({ action: "device-invite", value: { name: "MacBook Air" } }),
    );
    await expect(page.getByRole("button", { name: "Make a link", exact: true })).toBeVisible();
  } finally {
    await app.close();
  }
});

// ENCE-73: a build that does not offer the phone app raises no Connect your phone card, and its
// first mate is told that this build pairs no phone. An installed build reads Encephalon's profile
// whatever the launch's environment names (src/shared/encephalonProfile.ts).
test("asking an installed first mate to connect a phone offers its card only where the build offers the phone app", async () => {
  const app = await launchApp({ packaged: true, withMockProvider: true });
  try {
    const { page, mockProvider } = app;
    await askFirstmate(
      page,
      APP_CATALOG_PROMPT_MARKER +
        JSON.stringify({ action: "device-invite", value: { how: "phone" } }),
    );
    const offer = phoneOffer(null);
    if (ENCEPHALON_PROFILE.offerPhoneApp) {
      await handoverCard(page, offer);
      return;
    }
    // What the first mate heard back from its ask, which is all it has to tell the captain.
    const heard = (mockProvider?.requestBodies() ?? []).flatMap(
      (body) => latestServedTurn(body)?.toolResults ?? [],
    );
    expect(heard).toContain(NO_PHONE_APP_REFUSAL);
    await expectNoCard(page, offer.title);
  } finally {
    await app.close();
  }
});
