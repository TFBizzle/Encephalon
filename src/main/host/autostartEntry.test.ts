import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { autostartPath, desktopEntry, readAutostart, refreshAutostartName } from "./autostartEntry";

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

  it("relabels an earlier entry and changes no other byte", () => {
    write(earlier());
    expect(refreshAutostartName(entry())).toBe(true);
    expect(read()).toBe(earlier().replace("Name=Infinitary", "Name=Encephalon"));
    expect(read()).toBe(desktopEntry(exec));
  });

  // The two ways a Linux desktop turns an entry off are separate: GNOME flips the key
  // this writer sets, other desktops append Hidden=true. Each is kept byte for byte.
  it.each([
    ["GNOME's flipped key", earlier().replace("enabled=true", "enabled=false")],
    ["an appended Hidden=true", earlier(["Hidden=true"])],
  ])("keeps an entry turned off by %s turned off", (_, text) => {
    write(text);
    expect(refreshAutostartName(entry())).toBe(true);
    expect(read()).toBe(text.replace("Name=Infinitary", "Name=Encephalon"));
    expect(readAutostart(entry())).toBe(false);
  });

  it("leaves an absent entry absent", () => {
    expect(refreshAutostartName(entry())).toBe(false);
    expect(existsSync(autostartPath(entry()))).toBe(false);
  });

  it.each([
    ["another name", earlier().replace("Name=Infinitary", "Name=My own")],
    ["an extra key", earlier(["X-Custom=1"])],
    ["another program", earlier().replace(exec[0], "/opt/other/program")],
    ["Encephalon's own name already", earlier().replace("Name=Infinitary", "Name=Encephalon")],
    ["a duplicated group", `${earlier()}${earlier()}`],
    ["a duplicated Name", earlier().replace("Terminal=false", "Name=Mine\nTerminal=false")],
    [
      "reordered keys",
      earlier().replace("Type=Application\nName=Infinitary", "Name=Infinitary\nType=Application"),
    ],
    ["a changed key value", earlier().replace("Terminal=false", "Terminal=true")],
    ["a different Hidden value", earlier(["Hidden=false"])],
    ["a trailing comment", earlier(["# mine"])],
  ])("leaves an entry with %s as it is", (_, text) => {
    write(text);
    expect(refreshAutostartName(entry())).toBe(false);
    expect(read()).toBe(text);
  });

  it("never follows a link to relabel what it points at", () => {
    const target = join(configDir, "elsewhere.desktop");
    writeFileSync(target, earlier());
    mkdirSync(join(configDir, "autostart"), { recursive: true });
    symlinkSync(target, autostartPath(entry()));
    expect(refreshAutostartName(entry())).toBe(false);
    expect(readFileSync(target, "utf8")).toBe(earlier());
  });

  it("leaves no stray file beside the entry after a relabel", () => {
    write(earlier());
    refreshAutostartName(entry());
    expect(readdirSync(join(configDir, "autostart"))).toEqual(["encephalon.desktop"]);
  });
});
