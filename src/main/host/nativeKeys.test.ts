import { afterEach, describe, expect, it, vi } from "vitest";
import type { UserDataChoice } from "../userDataDir";
import type { KeychainFile } from "./keychainProcess";

/**
 * Every native key the app opens is named when its custody is made, so these
 * stand-ins record each name instead of reaching a real store.
 */
const opened = vi.hoisted(() => [] as string[]);
vi.mock("./darwinSecretCustody", () => ({
  loadDarwinCustodyApi: () => ({}),
  createDarwinSecretCustody: (_api: unknown, { service }: { service: string }) => {
    opened.push(service);
    return {};
  },
}));
vi.mock("./linuxSecretCustody", () => ({
  loadLibsecretApi: () => ({}),
  createLinuxSecretCustody: (_api: unknown, { store }: { store: string }) => {
    opened.push(store);
    return {};
  },
}));
vi.mock("./windowsSecretCustody", () => ({
  loadWindowsCustodyApi: () => ({}),
  createWindowsSecretCustody: (_api: unknown, { name }: { name: string }) => {
    opened.push(name);
    return {};
  },
}));
vi.mock("./windowsHelloKey", () => ({
  loadWindowsHelloApi: () => ({}),
  createWindowsHelloSigner: (_hello: unknown, _custody: unknown, name: string) => {
    opened.push(name);
    return {};
  },
}));
vi.mock("./darwinFreshAuthentication", () => ({ createDarwinFreshAuthentication: () => ({}) }));
vi.mock("./linuxFreshAuthentication", () => ({
  createLinuxFreshAuthentication: () => ({}),
  linuxDesktop: () => () => Promise.resolve(undefined),
}));
vi.mock("./windowsFreshAuthentication", () => ({ createWindowsFreshAuthentication: () => ({}) }));

import {
  nativeApprover,
  nativeSecrets,
  nativeStandbyLock,
  SECRET_APPROVER_NAMES,
  SECRET_STANDBY_NAMES,
  SECRETS_CUSTODY_NAMES,
} from "./nativeSecrets";

const noFile: KeychainFile = {
  status: async () => "unknown",
  unlock: async () => ({ kind: "failed", message: "not opened" }),
};

/** Every name one run opens, its Secrets, approval key and standby lock together. */
function namesOpened(platform: NodeJS.Platform, choice: UserDataChoice, packaged: boolean) {
  nativeSecrets({ platform, choice, packaged, keychainFile: noFile });
  nativeApprover({ platform, choice, packaged });
  nativeStandbyLock({
    platform,
    flavor: choice.kind === "flavor" ? choice.flavor : undefined,
    packaged,
  });
  return new Set(opened.splice(0));
}

afterEach(() => {
  opened.length = 0;
});

// Intent: the security audit's finding that a run from source opened the
// release's keys. Such a run is signed as any Electron on the computer may
// be, so a Keychain grant to it reaches programs that are not the app.
describe("the native keys a run opens", () => {
  const choices: UserDataChoice[] = [
    { kind: "flavor", flavor: "release", dir: "/data/release" },
    { kind: "flavor", flavor: "dev", dir: "/data/dev" },
    { kind: "isolated", dir: "/scratch" },
    { kind: "switch" },
  ];
  const platforms = ["darwin", "linux", "win32", "freebsd"] as const;

  it("opens none in a run from source, on any platform or folder", () => {
    for (const platform of platforms)
      for (const choice of choices)
        expect({ platform, choice, opened: [...namesOpened(platform, choice, false)] }).toEqual({
          platform,
          choice,
          opened: [],
        });
  });

  it("opens only its own flavor's in a packaged app on the person's own folder", () => {
    const names = [SECRETS_CUSTODY_NAMES, SECRET_STANDBY_NAMES, SECRET_APPROVER_NAMES];
    expect(new Set(names.flatMap((kept) => [kept.release, kept.dev])).size).toBe(6);
    for (const platform of ["darwin", "linux", "win32"] as const)
      for (const flavor of ["release", "dev"] as const) {
        const own = [SECRETS_CUSTODY_NAMES[flavor], SECRET_STANDBY_NAMES[flavor]];
        // Linux has no approval key (docs/secrets.md, "Remote decisions").
        if (platform !== "linux") own.push(SECRET_APPROVER_NAMES[flavor]);
        const choice: UserDataChoice = { kind: "flavor", flavor, dir: `/data/${flavor}` };
        expect(namesOpened(platform, choice, true)).toEqual(new Set(own));
      }
  });
});
