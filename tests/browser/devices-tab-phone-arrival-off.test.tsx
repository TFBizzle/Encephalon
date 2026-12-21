import type { DeviceView } from "@shared/devices";
import { expect, test, vi } from "vitest";
import { useShellStore } from "../../src/renderer/src/app/store";
import { fakeBridge } from "./bridge";
import { ADDRESSES, AIR, afterNextFrame, openDevices } from "./devicesTab";
import { freshHome } from "./freshHome";
import { openSize, openWindow } from "./window";

/**
 * ENCE-73: a page of a build that offers no phone app opens no phone pairing from the first mate's
 * Connect your phone card, and makes no link, even with a phone listed (docs/devices.md, "Asking
 * the first mate"). The page reads Encephalon's values, as a packaged app's does: the browser
 * project's setup marks pages as upstream's, so this file takes the mark off before its imports
 * read the profile (src/shared/encephalonProfile.ts).
 */
vi.hoisted(() => document.documentElement.removeAttribute("data-profile"));

const PHONE: DeviceView = { ...AIR, id: "pocket", name: "Pocket phone", system: "ios" };

test("a card put up for a phone opens no panel and makes no link on a page that offers no phone app", async () => {
  const bridge = fakeBridge(freshHome());
  bridge.answer("inf:devices:list", [PHONE]);
  bridge.answer("inf:devices:addresses", ADDRESSES);
  bridge.answer("inf:devices:sign-ins", []);
  bridge.answer("inf:devices:nearby", { state: "off", user: null, macs: [] });
  await openSize();
  await openWindow(bridge);
  await openDevices();

  useShellStore.setState({ pendingDeviceArrival: { make: "phone" } });
  await expect.poll(() => useShellStore.getState().pendingDeviceArrival).toBeNull();
  await afterNextFrame();
  expect(document.querySelector("[data-panel-state]")).toBeNull();
  expect(bridge.requests("inf:devices:invite")).toEqual([]);
});
