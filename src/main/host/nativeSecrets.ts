import type { HostCapabilities } from "@core/host";
import { hostPlatform } from "@core/platform";
import type { BuildFlavor } from "@shared/userDataFolders";
import type { MacApproverHost } from "../../core/secrets/approverKey";
import type { SecretCustody } from "../../core/secrets/custody";
import type { StandbyLockHost } from "../../core/standby/lock";
import { accountKeychainPath } from "../runEnvironment";
import type { UserDataChoice } from "../userDataDir";
import { createDarwinFreshAuthentication } from "./darwinFreshAuthentication";
import { createDarwinSecretCustody, loadDarwinCustodyApi } from "./darwinSecretCustody";
import type { KeychainFile } from "./keychainProcess";
import { createLinuxFreshAuthentication, linuxDesktop } from "./linuxFreshAuthentication";
import { createLinuxSecretCustody, loadLibsecretApi } from "./linuxSecretCustody";
import { createWindowsFreshAuthentication, type WindowHandle } from "./windowsFreshAuthentication";
import { createWindowsHelloSigner, loadWindowsHelloApi } from "./windowsHelloKey";
import { createWindowsSecretCustody, loadWindowsCustodyApi } from "./windowsSecretCustody";

/**
 * Protected Secrets in the app itself (docs/secrets.md, "Native custody"):
 * the native custody, fresh confirmation and Unlock gesture the person's own
 * app hands its core, so the core builds the protected owner. Only a packaged
 * app on the person's own data folder gets them (`nativeKeyFlavor`); every
 * other run, and every platform but macOS, Linux and Windows, gets none and
 * so offers no Secrets at all.
 */

export type HostSecrets = NonNullable<HostCapabilities["secrets"]>;

/**
 * Whose native keys this run may open: its Secrets, its approval key and its
 * standby lock. Only a packaged app opens any, and only its own flavor's. A
 * run from source is signed as any Electron on the computer may be, so a
 * Keychain grant to it would reach every such program. It gets none, not the
 * development flavor's: on the person's own folder those names hold no root
 * for the files sealed there, which would read as lost and offer Start over.
 */
function nativeKeyFlavor(choice: UserDataChoice, packaged: boolean): BuildFlavor | undefined {
  return packaged && choice.kind === "flavor" ? choice.flavor : undefined;
}

/**
 * The name each flavor's custody items carry: the Keychain service on macOS,
 * the Secret Service item's store attribute on Linux, the start of each
 * Credential Manager item's name on Windows. One per flavor, so the local
 * dev bundle never reads the release's root. Renaming one loses every
 * secret that flavor kept: its sealed files then sit beside no root.
 */
export const SECRETS_CUSTODY_NAMES: Readonly<Record<BuildFlavor, string>> = {
  release: "Encephalon Secrets",
  dev: "Encephalon Secrets (development)",
};

/**
 * The name this computer's own approval key is kept under when it approves
 * Secrets uses for another computer (docs/secrets.md, "Remote decisions"):
 * one per flavor, apart from that flavor's own Secrets, so approving never
 * reads them. A Mac keeps its key in its Keychain under it; a Windows PC's
 * Windows Hello key goes by it, and its Credential Manager item under it
 * keeps only the approval device id.
 */
export const SECRET_APPROVER_NAMES: Readonly<Record<BuildFlavor, string>> = {
  release: "Encephalon Secret Approvals",
  dev: "Encephalon Secret Approvals (development)",
};

/**
 * The name this computer's own lock is kept under when it keeps the first
 * mate's secrets with its copy (docs/devices.md, "Secrets on a computer that
 * keeps a copy"): one per flavor, apart from that flavor's own Secrets and
 * approvals, so neither ever reads the other.
 */
export const SECRET_STANDBY_NAMES: Readonly<Record<BuildFlavor, string>> = {
  release: "Encephalon Standby Secrets",
  dev: "Encephalon Standby Secrets (development)",
};

/**
 * This computer's lock for the secrets kept with its copy: on macOS, Linux
 * and Windows, only in a packaged app on the person's own data folder, as
 * Secrets are, and only where the computer can confirm the person. The work
 * mode keeps it; the first mate reads it when it starts here from the copy.
 */
export function nativeStandbyLock(input: {
  platform: NodeJS.Platform;
  flavor: BuildFlavor | undefined;
  packaged: boolean;
  /** The window a Windows confirmation belongs to; absent in a run with no window. */
  window?: () => WindowHandle | undefined;
}): StandbyLockHost | undefined {
  if (!input.packaged || !input.flavor) return undefined;
  const name = SECRET_STANDBY_NAMES[input.flavor];
  if (input.platform === "darwin") {
    const api = loadDarwinCustodyApi(accountKeychainPath());
    const authentication = createDarwinFreshAuthentication();
    if (!api || !authentication) return undefined;
    return { custody: createDarwinSecretCustody(api, { service: name }), authentication };
  }
  if (input.platform === "linux") {
    const api = loadLibsecretApi();
    const authentication = createLinuxFreshAuthentication();
    if (!api || !authentication) return undefined;
    return { custody: createLinuxSecretCustody(api, { store: name }), authentication };
  }
  if (input.platform === "win32") {
    const api = loadWindowsCustodyApi();
    const authentication = createWindowsFreshAuthentication({ window: input.window });
    if (!api || !authentication) return undefined;
    return { custody: createWindowsSecretCustody(api, { name }), authentication };
  }
  return undefined;
}

/**
 * What a Mac approves with: its own custody for its key and its own fresh
 * confirmation; or what a Windows PC approves with: Windows Hello's signer.
 */
export type NativeApprover = MacApproverHost;

/**
 * This computer's approver, made when its window becomes a view of another
 * computer: only on macOS and Windows, only in a run that opens native keys
 * (`nativeKeyFlavor`), as Secrets are. A Mac's needs Touch ID or the password to confirm the
 * person; a Windows PC's key is Windows Hello's, and where Windows Hello is
 * not set up the PC keeps none and says so.
 */
export function nativeApprover(input: {
  platform: NodeJS.Platform;
  choice: UserDataChoice;
  packaged: boolean;
}): NativeApprover | undefined {
  const flavor = nativeKeyFlavor(input.choice, input.packaged);
  if (!flavor) return undefined;
  const name = SECRET_APPROVER_NAMES[flavor];
  if (input.platform === "win32") {
    const hello = loadWindowsHelloApi();
    const custody = loadWindowsCustodyApi();
    if (!hello || !custody) return undefined;
    return {
      signer: createWindowsHelloSigner(hello, createWindowsSecretCustody(custody, { name }), name),
    };
  }
  if (input.platform !== "darwin") return undefined;
  const api = loadDarwinCustodyApi(accountKeychainPath());
  const authentication = createDarwinFreshAuthentication();
  if (!api || !authentication) return undefined;
  const touchId = createDarwinFreshAuthentication({ touchIdOnly: true });
  return {
    ...(touchId ? { touchId } : {}),
    custody: createDarwinSecretCustody(api, { service: name }),
    authentication,
  };
}

/** A disposable app brings its own custody and confirmation, including for its paired Mac. */
export function nativeApproverForView(
  override: HostSecrets | undefined,
  choice: UserDataChoice,
  packaged: boolean,
): NativeApprover | undefined {
  const authentication = override?.authentication;
  if (authentication)
    return {
      custody: override.approver ?? override.custody,
      authentication,
      touchId: authentication,
    };
  return nativeApprover({ platform: hostPlatform(), choice, packaged });
}

/**
 * The custody a move reads or makes this computer's approval key in
 * (docs/devices.md, "Approving devices in a move"): a Mac's alone. A Windows
 * PC's key is Windows Hello's, which a move never makes, since making it asks
 * the person; such a move carries the other devices.
 */
export function approverCustodyForMoves(input: Parameters<typeof nativeApprover>[0]) {
  const approver = nativeApprover(input);
  return approver && "custody" in approver ? approver.custody : undefined;
}

export type DarwinSecretsHost = {
  /**
   * The custody's keychain file in fresh child processes
   * (`createElectronKeychainFile`), whose unlock may still show macOS's unlock
   * dialog: the app's own process touched the store silently first, so it
   * never can (docs/architecture.md, "The latch").
   */
  keychainFile: KeychainFile;
  /** The keychain file custody opens: the account's own login keychain unless a check names another. */
  keychainPath?: string;
};

export type LinuxSecretsHost = {
  /** Whether this user's desktop session can show the store's prompt now (./sessionScreen.ts). */
  screen: () => Promise<boolean>;
};

export type WindowsSecretsHost = {
  /** The window Windows Hello's or the password's dialog belongs to; absent in a run with no window. */
  window?: () => WindowHandle | undefined;
};

/** What each platform composes for one custody name; undefined where its native store cannot load. */
export type NativeSecretsPlatforms = {
  darwin: (name: string, host: DarwinSecretsHost) => HostSecrets | undefined;
  linux: (name: string, host: LinuxSecretsHost) => HostSecrets | undefined;
  win32: (name: string, host: WindowsSecretsHost) => HostSecrets | undefined;
};

export function nativeSecrets(
  input: {
    platform: NodeJS.Platform;
    choice: UserDataChoice;
    packaged: boolean;
    keychainFile: KeychainFile;
    window?: () => WindowHandle | undefined;
    /** Linux only: whether the desktop session can show the store's prompt (`LinuxSecretsHost`). */
    screen?: () => Promise<boolean>;
  },
  platforms: NativeSecretsPlatforms = NATIVE_SECRETS,
): HostSecrets | undefined {
  const flavor = nativeKeyFlavor(input.choice, input.packaged);
  if (!flavor) return undefined;
  const name = SECRETS_CUSTODY_NAMES[flavor];
  if (input.platform === "darwin")
    return platforms.darwin(name, { keychainFile: input.keychainFile });
  if (input.platform === "linux")
    return platforms.linux(name, { screen: input.screen ?? (async () => true) });
  if (input.platform === "win32") return platforms.win32(name, { window: input.window });
  return undefined;
}

/**
 * The re-trust read of the macOS Unlock gesture: one read of each slot in the
 * app's own process with the Keychain's dialog allowed, so the person can
 * trust this app with an item again (that dialog is not latched). It waits
 * until they answer. Only Always Allow re-trusts the app: the dialog's default
 * Allow hands the value once and changes nothing, and Secrets opens with silent
 * reads. So it is unlocked only when every slot then reads silently too,
 * present or not.
 */
export function interactiveUnlock(
  interactive: SecretCustody,
  silent: SecretCustody,
): () => Promise<boolean> {
  const answers = async (custody: SecretCustody) => {
    let answered = true;
    for (const slot of ["root", "authority-head"] as const) {
      const read = await custody.read(slot);
      if (read.kind === "value") read.bytes.fill(0);
      else if (read.kind !== "absent") answered = false;
    }
    return answered;
  };
  return async () => (await answers(interactive)) && answers(silent);
}

/**
 * The macOS Unlock gesture: a fresh Keychain process unlocks the custody's own
 * keychain file by its path, with macOS's own dialog, then the re-trust read
 * decides. A silent child reads the lock first, so an open store asks nothing
 * and a missing file is not offered a dialog. Neither child's answer is the
 * reading: the slots' answers are.
 */
export function darwinUnlock(
  keychainPath: string,
  file: KeychainFile,
  retrust: () => Promise<boolean>,
): () => Promise<boolean> {
  return async () => {
    const state = await file.status(keychainPath);
    if (state === "locked" || state === "unknown") await file.unlock(keychainPath);
    return retrust();
  };
}

/**
 * Each platform's real composition. Exported so a live check composes exactly
 * this under a check-only name instead of a copy (docs/secrets.md, "In the app").
 */
export const NATIVE_SECRETS: NativeSecretsPlatforms = {
  darwin: (name, host) => {
    // By its path, never the default keychain: a run outside the logged-in
    // session, such as a system job, can get the Mac's System Keychain
    // (docs/secrets.md). Unlock opens the same file, never whichever store a
    // search finds.
    const keychainPath = host.keychainPath ?? accountKeychainPath();
    const api = loadDarwinCustodyApi(keychainPath);
    if (!api) return undefined;
    const authentication = createDarwinFreshAuthentication();
    const custody = createDarwinSecretCustody(api, { service: name });
    return {
      custody,
      ...(authentication ? { authentication } : {}),
      unlock: darwinUnlock(
        keychainPath,
        host.keychainFile,
        interactiveUnlock(
          createDarwinSecretCustody(api, { service: name, interactive: true }),
          custody,
        ),
      ),
    };
  },
  linux: (name, host) => {
    const api = loadLibsecretApi();
    if (!api) return undefined;
    const custody = createLinuxSecretCustody(api, { store: name });
    const authentication = createLinuxFreshAuthentication();
    return {
      custody,
      ...(authentication ? { authentication } : {}),
      unlock: () => custody.unlock(),
      keyringPassword: custody.keyringPassword,
      screen: host.screen,
      desktop: linuxDesktop(),
    };
  },
  // Credential Manager opens with the person's Windows session and has no
  // lock of its own, so there is no Unlock gesture (./windowsSecretCustody.ts).
  win32: (name, host) => {
    const api = loadWindowsCustodyApi();
    if (!api) return undefined;
    const authentication = createWindowsFreshAuthentication({ window: host.window });
    return {
      custody: createWindowsSecretCustody(api, { name }),
      ...(authentication ? { authentication } : {}),
    };
  },
};
