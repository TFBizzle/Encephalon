import { assertInstallerEnvironment } from "./installer-environment.ts";

/**
 * The file that lets a packaged Mac app be debugged, as the app's launcher
 * names it (ALLOWS_DEBUGGING, scripts/mac-app-launcher.m; docs/architecture.md,
 * "Only its own code"). Its folder is root's, so only an administrator makes
 * it, and only a disposable Mac's installed-update check does.
 */
export const ALLOWS_DEBUGGING =
  "/Library/Application Support/com.tfbizzle.encephalon.allow-debugging";

type Run = (command: string, args: string[]) => unknown;

export function allowDebugging(run: Run): void {
  assertInstallerEnvironment();
  run("/usr/bin/sudo", ["/usr/bin/touch", ALLOWS_DEBUGGING]);
}

export function endDebugging(run: Run): void {
  run("/usr/bin/sudo", ["/bin/rm", "-f", ALLOWS_DEBUGGING]);
}
