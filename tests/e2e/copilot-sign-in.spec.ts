import { readFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { expect, type Page, test } from "@playwright/test";
import { FORGE_SECTION_WORDS } from "../../src/shared/forges";
import {
  accountsCodeStepCopyAndOpen,
  accountsCodeStepWaiting,
  settingsForgeCodeExpired,
  settingsForgeNewCode,
} from "../../src/shared/i18n/messages.generated";
import { CODE_STEP_WORDS, COPILOT_PROVIDER_ID } from "../../src/shared/providers";
import { scratchDir } from "../helpers/scratchDirs";
import { seedAccountAuth, seedAccountRegistry, seedAccountStore } from "./accountFixtures";
import { type LaunchedApp, launchApp } from "./launch";
import { minimumWindowSize, resizeWindow } from "./layout";
import { windowShot } from "./pictures";
import { pressKey, typeInto } from "./windowKeys";

/**
 * The Copilot sign-in, step by step (INF-842, the captain's answers on
 * INF-838): the chip goes straight to the code, github.com is assumed with a
 * GitHub Enterprise row, one press copies the code and opens GitHub, Cancel
 * ends the wait quietly, an expired code offers a new one, and signing in
 * again asks nothing the account already knows. A new account is named by
 * the GitHub username that signed in.
 */

/** The code GitHub's stand-in hands out, and the token it grants once approved. */
const USER_CODE = "WDJB-MJHT";
const GRANTED = "gho_stand_in";
const ENTERPRISE = "acme.ghe.com";
const GITHUB = "GitHub";
/** The GitHub username the stand-in's `/user` answers with. */
const USERNAME = "octocat";

type StandIn = { approve: boolean; expiresIn: number; asked: string[]; opened: string[] };

/**
 * GitHub's device flow, answered in the app's main process where Pi asks
 * it, and the system browser replaced by a recorder: nothing here reaches
 * github.com or opens a page.
 */
async function standInGitHub(launched: LaunchedApp) {
  await launched.app.evaluate(
    ({ shell }, grants) => {
      const g = globalThis as unknown as { fetch: typeof fetch; __copilot?: StandIn };
      const real = g.fetch;
      const state: StandIn = { approve: false, expiresIn: 900, asked: [], opened: [] };
      g.__copilot = state;
      shell.openExternal = async (url: string) => {
        state.opened.push(url);
      };
      const json = (value: unknown) =>
        new Response(JSON.stringify(value), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      g.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
        const url = new URL(input instanceof Request ? input.url : String(input));
        if (url.pathname === "/login/device/code") {
          state.asked.push(url.host);
          return json({
            device_code: "device-stand-in",
            user_code: grants.code,
            verification_uri: `https://${url.host}/login/device`,
            expires_in: state.expiresIn,
            interval: 1,
          });
        }
        if (url.pathname === "/login/oauth/access_token")
          return json(
            state.approve ? { access_token: grants.token } : { error: "authorization_pending" },
          );
        if (url.pathname === "/copilot_internal/v2/token")
          return json({
            token: "tid=stand-in;exp=4000000000;proxy-ep=proxy.individual.githubcopilot.com",
            expires_at: 4000000000,
          });
        if (url.pathname === "/user")
          return json({ login: grants.login, id: 583231, type: "User" });
        if (url.pathname.endsWith("/models")) return json({ data: [] });
        if (url.hostname === "127.0.0.1") return real(input, init);
        return new Response("{}", { status: 404 });
      }) as typeof fetch;
    },
    { code: USER_CODE, token: GRANTED, login: USERNAME },
  );
}

function standIn(launched: LaunchedApp): Promise<StandIn> {
  return launched.app.evaluate(() => (globalThis as unknown as { __copilot: StandIn }).__copilot);
}

async function setStandIn(launched: LaunchedApp, change: Partial<StandIn>) {
  await launched.app.evaluate((_electron, next) => {
    Object.assign((globalThis as unknown as { __copilot: StandIn }).__copilot, next);
  }, change);
}

/**
 * GitHub's `copilot_internal/user`, where the app reads a Copilot account's
 * allowance with its stored GitHub sign-in (src/core/quota/providers/copilot.ts).
 * That read does not go through the stand-in above, so without this one it
 * reaches GitHub, or an Enterprise address, with a made-up sign-in. GitHub
 * refuses any sign-in but the one it granted, which is the proof a row asks
 * to sign in again on; the granted one reads as a seat that meters nothing.
 */
async function standInCopilotUsage(): Promise<{ server: Server; url: string }> {
  const server = createServer((request, response) => {
    const bearer = (request.headers.authorization ?? "").replace(/^Bearer /, "");
    response.writeHead(bearer === GRANTED ? 200 : 401, { "content-type": "application/json" });
    response.end(
      JSON.stringify(
        bearer === GRANTED
          ? {
              copilot_plan: "enterprise",
              quota_snapshots: {
                chat: { unlimited: true },
                completions: { unlimited: true },
                premium_interactions: { unlimited: true },
              },
            }
          : { message: "Bad credentials" },
      ),
    );
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  return { server, url: `http://127.0.0.1:${port}/copilot_internal/user` };
}

let usage: { server: Server; url: string } | undefined;

test.beforeEach(async () => {
  usage = await standInCopilotUsage();
});

test.afterEach(async () => {
  const server = usage?.server;
  usage = undefined;
  if (server) await new Promise<void>((resolve) => server.close(() => resolve()));
});

/** The app's environment, with its Copilot allowance read sent to the stand-in. */
function usageEnv(): Record<string, string> {
  if (!usage) throw new Error("The Copilot allowance stand-in starts before each test.");
  return { INFINITARY_COPILOT_USAGE_URL: usage.url };
}

/** A private clipboard stand-in: no test reads or changes the person's clipboard. */
async function standInClipboard(page: Page) {
  await page.evaluate(() => {
    const writes: string[] = [];
    (window as unknown as { __copied: string[] }).__copied = writes;
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: {
        writeText: async (text: string) => {
          writes.push(text);
        },
      },
    });
  });
}

const copied = (page: Page) =>
  page.evaluate(() => (window as unknown as { __copied: string[] }).__copied);

test("the first screen's Copilot chip goes straight to the code, by keys, through every way it can end", async () => {
  test.setTimeout(180_000);
  const launched = await launchApp({ env: usageEnv() });
  try {
    const { app, page } = launched;
    await standInGitHub(launched);
    await standInClipboard(page);
    const gate = page.locator("[data-first-run-gate]");
    await expect(gate).toHaveAttribute("data-first-run-gate", "open", { timeout: 20_000 });
    const chip = gate.locator(`[data-connect-provider="${COPILOT_PROVIDER_ID}"]`);
    const step = gate.locator("[data-code-step]");
    const primary = step.getByRole("button", {
      name: accountsCodeStepCopyAndOpen({ site: GITHUB }),
    });

    // The chip asks no browser-or-key question: the code is the first thing shown.
    // Where the first mate lives comes first: This computer, by its key too.
    await pressKey(page.locator('[data-gate-choice="here"]'), "Enter");
    await pressKey(chip, "Enter");
    await expect(step.locator("[data-code-step-code]")).toHaveText(USER_CODE);
    await expect(gate.locator("[data-connect-method]")).toHaveCount(0);
    await expect(step.locator("[data-code-step-waiting]")).toContainText(
      accountsCodeStepWaiting({ site: GITHUB }),
    );
    await expect(primary).toBeFocused();
    expect((await standIn(launched)).asked).toEqual(["github.com"]);

    await resizeWindow(app, page, await minimumWindowSize(app));
    const fits = await step.evaluate((element) => {
      const box = element.getBoundingClientRect();
      return box.top >= 0 && box.bottom <= window.innerHeight;
    });
    expect(fits).toBe(true);
    await windowShot(page, test.info().outputPath("code-step-smallest-window.png"));
    await resizeWindow(app, page, { width: 1180, height: 760 });

    await pressKey(primary, "Enter");
    await expect(step.locator("[data-code-step-line]").getByRole("status")).toHaveText(
      FORGE_SECTION_WORDS.copied,
    );
    expect(await copied(page)).toEqual([USER_CODE]);
    expect((await standIn(launched)).opened).toEqual(["https://github.com/login/device"]);

    await pressKey(step.getByRole("button", { name: CODE_STEP_WORDS.useEnterprise }), "Enter");
    const field = step.getByLabel(CODE_STEP_WORDS.enterpriseLabel);
    await typeInto(field, "not a host!");
    await pressKey(field, "Enter");
    await expect(step.getByRole("alert")).toHaveText(CODE_STEP_WORDS.badEnterprise);
    await field.fill(ENTERPRISE);
    await pressKey(field, "Enter");
    await expect
      .poll(async () => (await standIn(launched)).asked)
      .toEqual(["github.com", ENTERPRISE]);
    await expect(step.locator("[data-code-step-code]")).toHaveText(USER_CODE);
    await expect(step.locator("[data-code-step-waiting]")).toContainText(
      accountsCodeStepWaiting({ site: ENTERPRISE }),
    );

    await pressKey(step.getByRole("button", { name: "Cancel", exact: true }), "Enter");
    await expect(step).toHaveCount(0);
    await expect(chip).toBeVisible();
    await expect(gate.getByRole("alert")).toHaveCount(0);
    expect(await page.evaluate(() => window.infinitary.accounts.list())).toEqual([]);

    await setStandIn(launched, { expiresIn: 2 });
    await pressKey(chip, "Enter");
    const expired = gate.locator("[data-code-expired]");
    await expect(expired).toContainText(settingsForgeCodeExpired(), { timeout: 20_000 });
    await setStandIn(launched, { expiresIn: 900 });
    await pressKey(expired.getByRole("button", { name: settingsForgeNewCode() }), "Enter");
    await expect(step.locator("[data-code-step-code]")).toHaveText(USER_CODE);

    await setStandIn(launched, { approve: true });
    await expect
      .poll(
        async () =>
          (await page.evaluate(() => window.infinitary.accounts.list())).map(
            ({ providerId, label }) => ({ providerId, label }),
          ),
        { timeout: 20_000 },
      )
      .toEqual([{ providerId: COPILOT_PROVIDER_ID, label: USERNAME }]);
    await expect(step).toHaveCount(0);
  } finally {
    await launched.close();
  }
});

test("signing in again to a GitHub Enterprise Copilot account asks nothing it already knows", async () => {
  test.setTimeout(120_000);
  const userDataDir = scratchDir("infinitary-copilot-");
  const accountId = "acct_copilot_enterprise";
  const authPath = join(userDataDir, "accounts", COPILOT_PROVIDER_ID, accountId, "auth.json");
  seedAccountStore(userDataDir, COPILOT_PROVIDER_ID, accountId, { recursive: true, mode: 0o700 });
  // A lapsed sign-in at a GitHub Enterprise address, as Pi keeps one.
  seedAccountAuth(
    userDataDir,
    COPILOT_PROVIDER_ID,
    accountId,
    {
      [COPILOT_PROVIDER_ID]: {
        type: "oauth",
        refresh: "gho_lapsed",
        access: "tid=lapsed;exp=1;proxy-ep=proxy.individual.githubcopilot.com",
        expires: 1,
        enterpriseUrl: ENTERPRISE,
      },
    },
    { mode: 0o600 },
  );
  seedAccountRegistry(
    userDataDir,
    [
      {
        id: accountId,
        providerId: COPILOT_PROVIDER_ID,
        kind: "subscription_oauth",
        label: "Work",
        enabled: true,
        createdAt: 1,
      },
    ],
    {},
    { mode: 0o600 },
  );
  const launched = await launchApp({ userDataDir, env: usageEnv() });
  try {
    const { page } = launched;
    await standInGitHub(launched);
    await page.getByRole("button", { name: "Settings", exact: true }).click();
    await page.getByRole("tab", { name: "Intelligence" }).click();
    const list = page.locator("[data-subscriptions-list]");
    const row = list.locator(`[data-account-row="${accountId}"]`);
    await pressKey(row.getByRole("button", { name: "Sign in", exact: true }), "Enter");

    const step = list.locator("[data-code-step]");
    await expect(step.locator("[data-code-step-code]")).toHaveText(USER_CODE);
    await expect(step.locator("[data-code-step-waiting]")).toContainText(
      accountsCodeStepWaiting({ site: ENTERPRISE }),
    );
    await expect(list.locator("[data-enterprise-step]")).toHaveCount(0);
    await expect(list.locator("[data-connect-aside] input")).toHaveCount(0);
    expect((await standIn(launched)).asked).toEqual([ENTERPRISE]);

    await setStandIn(launched, { approve: true });
    await expect(step).toHaveCount(0, { timeout: 20_000 });
    await expect(list.locator('[data-settings-error="sign-in"]')).toHaveCount(0);
    const stored = JSON.parse(readFileSync(authPath, "utf8"))[COPILOT_PROVIDER_ID];
    expect(stored).toMatchObject({ refresh: GRANTED, enterpriseUrl: ENTERPRISE });
  } finally {
    await launched.close();
  }
});
