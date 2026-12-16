import * as m from "@shared/i18n/messages.generated";
import { expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { fakeBridge } from "./bridge";
import { shown } from "./devicesTab";
import { freshHome, subscribed } from "./freshHome";
import { openSize, openWindow } from "./window";

/**
 * Encephalon turns the move from kunchenguid/firstmate off
 * (`OFFER_MOVE_FROM_FIRSTMATE`, docs/encephalon/4, C2): Settings -> Projects
 * draws no Migrate button and command search finds no command for it.
 */
test("Settings -> Projects and command search offer no kunchenguid/firstmate migration", async () => {
  const bridge = fakeBridge(subscribed(await freshHome()));

  await openSize();
  await openWindow(bridge);

  await userEvent.click(page.getByRole("button", { name: "Settings", exact: true }));
  await userEvent.click(page.getByRole("tab", { name: "Projects", exact: true }));
  const addRow = await shown("[data-add-project]");
  await expect
    .element(
      page
        .elementLocator(addRow)
        .getByRole("button", { name: m.settingsAddProjectFirstmate(), exact: true }),
    )
    .not.toBeInTheDocument();

  bridge.push("inf:keyboard:command", { command: "commands.search" });
  const search = page.getByRole("combobox", { name: "Search commands and cards" });
  await expect.element(search).toBeVisible();
  await userEvent.fill(search, "kunchenguid/firstmate");
  await expect
    .element(page.getByRole("option", { name: /Migrate a kunchenguid\/firstmate setup/ }))
    .not.toBeInTheDocument();
});
