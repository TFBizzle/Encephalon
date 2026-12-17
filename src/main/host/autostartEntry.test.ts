import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  autostartPath,
  desktopEntry,
  readAutostart,
  refreshAutostartName,
} from "./autostartEntry";

// ENCE-129 part 2: a Linux startup entry says Encephalon, and only an entry
// an earlier version of this writer made is relabelled, changing nothing else.
describe("the Linux autostart entry's label", () => {
  let configDir: string;
  const exec = ["/home/person/Apps/Encephalon-0.1.2.AppImage"] as const;
  const entry = () => ({ configDir, name: "encephalon", exec });
  const earlier = (extra: string[] = []) =>
    [
      "[Desktop Entry]",
      "Type=Application",
      "Name=Infinitary",
      `Exec=${exec[0]}`,
      "Terminal=false",
      "X-GNOME-Autostart-enabled=true",
      ...extra,
      "",
    ].join("\n");
  const write = (text: string) => {
    mkdirSync(join(configDir, "autostart"), { recursive: true });
    writeFileSync(autostartPath(entry()), text);
  };
  const read = () => readFileSync(autostartPath(entry()), "utf8");

  beforeEach(() => {
    configDir = mkdtempSync(join(tmpdir(), "autostart-"));
  });
  afterEach(() => rmSync(configDir, { recursive: true, force: true }));

  it("writes Name=Encephalon and keeps the file name", () => {
    expect(desktopEntry(exec)).toContain("\nName=Encephalon\n");
    expect(autostartPath(entry())).toBe(join(configDir, "autostart", "encephalon.desktop"));
  });

  it("relabels an earlier entry and changes no other line", () => {
    write(earlier());
    expect(refreshAutostartName(entry())).toBe(true);
    expect(read()).toBe(earlier().replace("Name=Infinitary", "Name=Encephalon"));
    expect(read()).toBe(desktopEntry(exec));
  });

  it("keeps an entry the desktop turned off turned off", () => {
    write(earlier(["Hidden=true"]).replace("enabled=true", "enabled=false"));
    expect(refreshAutostartName(entry())).toBe(true);
    expect(read()).toContain("Name=Encephalon");
    expect(readAutostart(entry())).toBe(false);
  });

  it("leaves an absent entry absent", () => {
    expect(refreshAutostartName(entry())).toBe(false);
    expect(existsSync(autostartPath(entry()))).toBe(false);
  });

  it("leaves custom or ambiguous entries as they are", () => {
    for (const text of [
      earlier().replace("Name=Infinitary", "Name=My own"),
      earlier(["X-Custom=1"]),
      earlier().replace(exec[0], "/opt/other/program"),
      earlier().replace("Name=Infinitary", "Name=Encephalon"),
    ]) {
      write(text);
      expect(refreshAutostartName(entry())).toBe(false);
      expect(read()).toBe(text);
    }
  });
});
