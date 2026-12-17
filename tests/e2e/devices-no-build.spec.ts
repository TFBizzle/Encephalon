import { joinHome } from "@core/helper/join";
import { catalogRefreshesSettled } from "@core/pi/modelRuntime";
import { expect, test } from "@playwright/test";
import { deviceLabel, deviceWords, installItThereWords } from "@shared/devices";
import {
  DEVICE_UPDATE_ACTIONS,
  deviceUpdateActionId,
  deviceUpdateBody,
  deviceUpdateCardId,
  deviceUpdateTitle,
} from "@shared/deviceUpdateNudge";
import * as m from "@shared/i18n/messages.generated";
import { scratchDir } from "../helpers/scratchDirs";
import { BUILDER, openDevices, reachDot, selectDevice } from "./deviceFixtures";
import { FIRST_CONTACT_TIMEOUT_MS } from "./helperContact";
import { type HelperRun, startHelper } from "./helperRun";
import { type LaunchedApp, launchApp } from "./launch";

/**
 * A computer this one has no build for (docs/devices.md, "A computer this
 * one has no build for"): a home whose release source keeps no update feed
 * has nothing to send a Linux computer on an older version, so it tries no
 * update, and its card and its row say to install it there by hand.
 */
test("a Linux computer the home has nothing to send is never tried, and says to install it there", async () => {
  process.env.PI_OFFLINE = "1";
  const app: LaunchedApp = await launchApp({
    withMockProvider: true,
    env: {
      INFINITARY_NO_UPDATE_FEED: "1",
      INFINITARY_JOINS_FROM_ANOTHER_MAC: "1",
      INFINITARY_DEVICE_NAME: "Mac mini",
    },
  });
  const runs: HelperRun[] = [];
  try {
    const { page } = app;
    const thisVersion = await app.app.evaluate(({ app: electron }) => electron.getVersion());
    const invite = await page.evaluate(() => window.infinitary.devices.invite({ kind: "work" }));
    const dataDir = scratchDir("infinitary-e2e-no-build-");
    const joined = await joinHome({
      text: invite.link,
      platform: "linux",
      dataDir,
      io: { say: () => {}, ask: async () => "yes" },
      device: { name: "Build server", user: BUILDER },
      timeoutMs: 5_000,
    });
    if (!joined.ok) throw new Error(joined.reason);
    const deviceId = joined.grant.deviceId;
    const server = { name: "Build server", user: BUILDER.name, onThisMac: false };
    const label = deviceLabel(server);

    // Each update order the computer is sent: none, however long it stays connected.
    let orders = 0;
    const oldApp = "0.0.1";
    const started = startHelper({
      dataDir,
      appVersion: oldApp,
      system: { system: "linux", chip: "arm64" },
      say: () => {},
      retryMs: [50],
      log: () => {},
      update: async () => {
        orders += 1;
        return { restarts: false };
      },
    });
    if (!started.ok) throw new Error(started.reason);
    runs.push(started.run);
    await expect
      .poll(() => started.run.state().contact, { timeout: FIRST_CONTACT_TIMEOUT_MS })
      .toBe("in-reach");

    // The list says it, and the one card for it has nothing to press but Got it.
    const listed = async () =>
      (await page.evaluate(() => window.infinitary.devices.list())).find(
        (device) => device.id === deviceId,
      );
    await expect.poll(async () => (await listed())?.noBuild).toBe(true);
    const other = { app: oldApp, than: "older", takesWork: true, updateBy: "connection" } as const;
    expect((await listed())?.otherVersion).toEqual(other);
    const nudgeId = deviceUpdateCardId(deviceId);
    const nudge = async () =>
      (await page.evaluate(() => window.infinitary.cards.list())).filter(
        (card) => card.id === nudgeId,
      );
    await expect.poll(async () => (await nudge()).length).toBe(1);
    const facts = {
      ...server,
      deviceId,
      system: "linux" as const,
      noBuild: true as const,
      other,
      homeApp: thisVersion,
    };
    const [card] = await nudge();
    expect(card?.title).toBe(deviceUpdateTitle(facts));
    expect(card?.body).toBe(deviceUpdateBody(facts));
    expect(card?.body).not.toContain("The last update was refused.");
    expect(card?.actions.map((action) => ({ id: action.id, label: action.label }))).toEqual([
      {
        id: deviceUpdateActionId(DEVICE_UPDATE_ACTIONS.notNow, `${thisVersion}>${oldApp}`),
        label: "Got it",
      },
    ]);

    // Its row says the same, with Restart Infinitary, the button its words name, and no Match.
    await openDevices(page);
    const row = await selectDevice(page, deviceId);
    await expect(reachDot(row)).toHaveAttribute("data-tone", "ok");
    await expect(row).toContainText(
      deviceWords.otherVersion(other, false, undefined, undefined, true),
    );
    await expect(
      row.getByRole("button", {
        name: m.settingsDevicesMatchNamed({ device: label }),
        exact: true,
      }),
    ).toHaveCount(0);
    await expect(
      row.getByRole("button", { name: m.devicesRestartNamed({ device: label }), exact: true }),
    ).toBeVisible();

    // An update asked for it all the same, as a window on an older version
    // asks, is refused in the same words before anything is asked there.
    const refused = await page.evaluate(
      (id) =>
        window.infinitary.devices.update(id).then(
          () => "updated",
          (error: unknown) => String(error instanceof Error ? error.message : error),
        ),
      deviceId,
    );
    expect(refused).toContain(installItThereWords(label, true));
    expect(orders).toBe(0);
    expect(started.run.state().contact).toBe("in-reach");
    expect((await listed())?.updating).toBeUndefined();
    expect(await nudge()).toHaveLength(1);
  } finally {
    await Promise.all(runs.map((run) => run.stop()));
    await catalogRefreshesSettled();
    await app.close();
  }
});
