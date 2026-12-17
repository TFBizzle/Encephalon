import {
  chmodSync,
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

  it("fails quietly and leaves the entry whole when it cannot stage the rewrite", () => {
    write(earlier());
    chmodSync(join(configDir, "autostart"), 0o555);
    try {
      expect(refreshAutostartName(entry())).toBe(false);
      expect(read()).toBe(earlier());
    } finally {
      chmodSync(join(configDir, "autostart"), 0o755);
    }
    expect(readdirSync(join(configDir, "autostart"))).toEqual(["encephalon.desktop"]);
  });
});

// The programs the real Linux builds start, read from the published 0.1.2 files: the Ubuntu and
// Fedora packages' launcher in the install folder, an AppImage under its published name, and
// an AppImage kept in a folder whose name holds a space, which Exec must quote.
describe.each([
  ["the deb and rpm launcher", ["/opt/encephalon/resources/launcher/encephalon"]],
  ["an AppImage", ["/home/person/Applications/encephalon-0.1.2-linux-x86_64.AppImage"]],
  [
    "an AppImage in a folder with a space",
    ["/home/person/My Apps/encephalon-0.1.2-linux-x86_64.AppImage"],
  ],
] as const)("the entry for %s", (_, program) => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "autostart-real-"));
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  // A bounded check over every entry that differs from the earlier writer's in one of its five
  // fixed lines (kept, missing, changed or doubled), with either way a desktop turns it off or
  // none: 4^5 shapes x 2 GNOME values x 3 Hidden forms. The refresh may rewrite exactly the
  // unchanged ones, and then only their Name line; it must leave every other byte alone.
  it("relabels exactly the earlier writer's entries, across every bounded shape", () => {
    const entry = { configDir: dir, name: "encephalon", exec: program };
    const base = [
      "[Desktop Entry]",
      "Type=Application",
      "Name=Infinitary",
      `Exec=${desktopEntry(program).split("\n")[3]?.slice(5)}`,
      "Terminal=false",
    ];
    const forms = [
      (line: string) => [line],
      () => [],
      (line: string) => [`${line}x`],
      (line: string) => [line, line],
    ];
    let relabelled = 0;
    let kept = 0;
    for (let shape = 0; shape < 4 ** 5; shape++) {
      const lines = base.flatMap(
        (line, at) => forms[Math.floor(shape / 4 ** at) % 4]?.(line) ?? [],
      );
      const untouched = Array.from({ length: 5 }, (_, at) => Math.floor(shape / 4 ** at) % 4).every(
        (form) => form === 0,
      );
      for (const gnome of ["true", "false"]) {
        for (const hidden of [[], ["Hidden=true"], ["Hidden=false"]]) {
          const text = [...lines, `X-GNOME-Autostart-enabled=${gnome}`, ...hidden, ""].join("\n");
          mkdirSync(join(dir, "autostart"), { recursive: true });
          writeFileSync(autostartPath(entry), text);
          const changed = refreshAutostartName(entry);
          const owned = untouched && hidden[0] !== "Hidden=false";
          expect(changed).toBe(owned);
          expect(readFileSync(autostartPath(entry), "utf8")).toBe(
            owned ? text.replace("Name=Infinitary", "Name=Encephalon") : text,
          );
          if (owned) relabelled++;
          else kept++;
        }
      }
    }
    expect([relabelled, kept]).toEqual([4, 4 ** 5 * 6 - 4]);
  });
});
