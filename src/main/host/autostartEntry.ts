import { randomBytes } from "node:crypto";
import {
  closeSync,
  lstatSync,
  mkdirSync,
  openSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
  writeSync,
} from "node:fs";
import { join } from "node:path";
import { OWN_APP_NAME } from "@shared/codeNames";

/**
 * Start at login on a Linux desktop (docs/architecture.md, "Desktop platform
 * facts"): an XDG autostart entry, `<config>/autostart/<name>.desktop`,
 * which the desktops the app supports start when the person signs in. The
 * config folder is `$XDG_CONFIG_HOME` (Electron's `appData` there), so an
 * isolated run writes into its own throwaway folder, never the person's.
 */
export type AutostartEntry = {
  /** `$XDG_CONFIG_HOME`, or `~/.config`. */
  configDir: string;
  /** The entry's file name without `.desktop`: one per flavor, as userData is. */
  name: string;
  /** The program and its arguments that start this app. */
  exec: readonly string[];
};

export function autostartPath(entry: Pick<AutostartEntry, "configDir" | "name">): string {
  return join(entry.configDir, "autostart", `${entry.name}.desktop`);
}

/**
 * Whether the entry starts the app at login. An entry a desktop's own
 * settings turned off (`Hidden=true`, or GNOME's
 * `X-GNOME-Autostart-enabled=false`) does not, and neither does none.
 */
export function readAutostart(entry: Pick<AutostartEntry, "configDir" | "name">): boolean {
  let text: string;
  try {
    text = readFileSync(autostartPath(entry), "utf8");
  } catch {
    return false;
  }
  return (
    !/^\s*Hidden\s*=\s*true\s*$/im.test(text) &&
    !/^\s*X-GNOME-Autostart-enabled\s*=\s*false\s*$/im.test(text)
  );
}

/** Writes the entry, or removes it; a failure throws, so Settings says it did not change. */
export function writeAutostart(entry: AutostartEntry, enabled: boolean): void {
  const path = autostartPath(entry);
  if (!enabled) {
    rmSync(path, { force: true });
    return;
  }
  mkdirSync(join(entry.configDir, "autostart"), { recursive: true });
  writeFileSync(path, desktopEntry(entry.exec), { mode: 0o644 });
}

/**
 * The name earlier versions wrote into `Name=`, which a desktop shows in its
 * startup list.
 */
const EARLIER_NAME = "Infinitary";

/**
 * Relabels an entry this writer made under the name earlier versions gave it,
 * changing the `Name=` line and nothing else: `Exec`, flags, line order and
 * whether a desktop turned the entry off stay as they are. Ownership is
 * positive: a regular file (never a link, whose target may be anyone's) whose
 * lines are exactly what the earlier writer wrote for this run's own `Exec`,
 * apart from the two ways a desktop turns an entry off: GNOME flips
 * `X-GNOME-Autostart-enabled`, other desktops append `Hidden=true`. An absent,
 * custom, duplicated or otherwise changed entry is left alone, and a failed
 * rewrite leaves the original file in place. Returns whether it rewrote.
 */
export function refreshAutostartName(
  entry: Pick<AutostartEntry, "configDir" | "name" | "exec">,
): boolean {
  const path = autostartPath(entry);
  // Created exclusively, so a path this call did not make is never one it removes.
  const temp = `${path}.${randomBytes(6).toString("hex")}.tmp`;
  let created = false;
  try {
    const stat = lstatSync(path);
    if (!stat.isFile()) return false;
    const original = readFileSync(path, "utf8");
    const lines = original.split("\n");
    if (!isEarlierEntry(lines, entry.exec)) return false;
    lines[lines.indexOf(`Name=${EARLIER_NAME}`)] = `Name=${OWN_APP_NAME}`;
    const bytes = Buffer.from(lines.join("\n"));
    const fd = openSync(temp, "wx", stat.mode & 0o777);
    created = true;
    try {
      // One write may take fewer bytes than asked.
      for (let done = 0; done < bytes.length; ) done += writeSync(fd, bytes, done);
    } finally {
      closeSync(fd);
    }
    // A desktop or the person may have changed, turned off or removed the entry since the first
    // read; the rename would otherwise put the older text back over that change.
    if (!lstatSync(path).isFile() || readFileSync(path, "utf8") !== original) {
      discard(temp);
      return false;
    }
    renameSync(temp, path);
    return true;
  } catch {
    if (created) discard(temp);
    return false;
  }
}

/** Removes a staging file this call made; a failure to remove it never stops the app from opening. */
function discard(temp: string): void {
  try {
    rmSync(temp, { force: true });
  } catch {
    // The entry itself is intact; only a stray staging file remains.
  }
}

/**
 * Whether a launch refreshes its startup entry: the app names an entry only for a run on its
 * own data folder (a window beside a running command included), and a disposable profile, set
 * by a switch or a setting, never reaches the person's config.
 */
export function refreshesAutostart(launch: {
  autostartName?: string | undefined;
  isolatedUserDataDir?: string | undefined;
}): boolean {
  return launch.autostartName !== undefined && launch.isolatedUserDataDir === undefined;
}

/** Whether `lines` are the earlier writer's entry for `exec`, with at most the desktop's own disable flags. */
function isEarlierEntry(lines: readonly string[], exec: readonly string[]): boolean {
  const body = lines.at(-1) === "" ? lines.slice(0, -1) : lines;
  // i18n-exempt: the freedesktop.org keys the earlier writer wrote, read back as they were, never shown.
  const head = [
    "[Desktop Entry]",
    "Type=Application",
    `Name=${EARLIER_NAME}`,
    `Exec=${desktopEntryExec(exec)}`,
    "Terminal=false",
  ];
  const [enabled, ...rest] = body.slice(head.length);
  const flagged =
    enabled === "X-GNOME-Autostart-enabled=true" || enabled === "X-GNOME-Autostart-enabled=false";
  return (
    lines.at(-1) === "" &&
    head.every((line, at) => body[at] === line) &&
    flagged &&
    (rest.length === 0 || (rest.length === 1 && rest[0] === "Hidden=true"))
  );
}

/** The entry's text (the freedesktop.org Desktop Entry Specification). */
export function desktopEntry(exec: readonly string[]): string {
  return [
    "[Desktop Entry]",
    "Type=Application",
    `Name=${OWN_APP_NAME}`,
    `Exec=${desktopEntryExec(exec)}`,
    "Terminal=false",
    "X-GNOME-Autostart-enabled=true",
    "",
  ].join("\n");
}

/**
 * One argument of `Exec`: `%` doubled, as it starts a field code; quoted
 * when it holds a space or another reserved character, with `"`, `` ` ``,
 * `$` and `\` escaped inside the quotes. `desktopEntry` then doubles every
 * backslash, because the value is a string whose own escapes come first.
 */
function execArgument(argument: string): string {
  const plain = argument.replace(/%/g, "%%");
  if (!/[\s"'\\><~|&;$*?#()`]/.test(plain)) return plain;
  return `"${plain.replace(/(["`$\\])/g, "\\$1")}"`;
}

/** The `Exec` value for a program and its arguments. */
function desktopEntryExec(exec: readonly string[]): string {
  return exec.map(execArgument).join(" ").replace(/\\/g, "\\\\");
}
