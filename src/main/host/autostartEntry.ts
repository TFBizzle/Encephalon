import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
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
 * startup list. Only an entry this writer made carries it beside our own
 * `Exec`, so it is the mark of an entry that is ours to relabel.
 */
const EARLIER_NAME = "Infinitary";

/** The keys this writer sets, and the two a desktop's own settings add or flip when a person turns the entry off. */
const OWNED_KEYS = new Set([
  "type",
  "name",
  "exec",
  "terminal",
  "x-gnome-autostart-enabled",
  "hidden",
]);

/**
 * Relabels an entry this writer made under the name earlier versions gave it,
 * changing the `Name=` line and nothing else: `Exec`, flags, order and
 * whether a desktop turned the entry off stay as they are. An absent entry, a
 * custom one (another name, another program, any key this writer never sets)
 * and one that cannot be read are left alone. Returns whether it rewrote.
 */
export function refreshAutostartName(
  entry: Pick<AutostartEntry, "configDir" | "name" | "exec">,
): boolean {
  const path = autostartPath(entry);
  try {
    const text = readFileSync(path, "utf8");
    const lines = text.split("\n");
    const keys: string[] = [];
    let nameLine = -1;
    let exec: string | undefined;
    for (const [at, line] of lines.entries()) {
      const key = /^\s*([A-Za-z0-9-]+)\s*=/.exec(line)?.[1]?.toLowerCase();
      if (key === undefined) continue;
      keys.push(key);
      if (key === "name") nameLine = at;
      if (key === "exec") exec = line.replace(/^\s*Exec\s*=/i, "");
    }
    if (nameLine < 0 || keys.some((key) => !OWNED_KEYS.has(key))) return false;
    if (lines[nameLine] !== `Name=${EARLIER_NAME}`) return false;
    if (exec !== desktopEntryExec(entry.exec)) return false;
    lines[nameLine] = `Name=${OWN_APP_NAME}`;
    writeFileSync(path, lines.join("\n"), { mode: 0o644 });
    return true;
  } catch {
    return false;
  }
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
