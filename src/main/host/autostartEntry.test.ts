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
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  autostartPath,
  desktopEntry,
  readAutostart,
  refreshAutostartName,
  refreshesAutostart,
} from "./autostartEntry";

// Faults the real filesystem cannot be told to make at one exact step: a write that takes fewer
// bytes than asked, an entry changed after the rewrite is staged, and a rename that fails.
const fault = vi.hoisted(() => ({
  shortWrites: false,
  afterStaged: undefined as (() => void) | undefined,
  renameFails: false,
}));
vi.mock("node:fs", async (importActual) => {
  const actual = await importActual<typeof import("node:fs")>();
  return {
    ...actual,
    writeSync: ((fd: number, buffer: Buffer, offset: number, ...rest: unknown[]) =>
      fault.shortWrites
        ? actual.writeSync(fd, buffer, offset, Math.min(7, buffer.length - offset))
        : (actual.writeSync as (...a: unknown[]) => number)(fd, buffer, offset, ...rest)) as never,
    closeSync: (fd: number) => {
      actual.closeSync(fd);
      fault.afterStaged?.();
    },
    renameSync: (from: string, to: string) => {
      if (fault.renameFails) throw new Error("rename refused");
      actual.renameSync(from, to);
    },
  };
});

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
  afterEach(() => {
    fault.shortWrites = false;
    fault.afterStaged = undefined;
    fault.renameFails = false;
    rmSync(configDir, { recursive: true, force: true });
  });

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

  it("writes every byte when one write takes fewer than it was given", () => {
    write(earlier());
    fault.shortWrites = true;
    expect(refreshAutostartName(entry())).toBe(true);
    expect(read()).toBe(earlier().replace("Name=Infinitary", "Name=Encephalon"));
  });

  it("keeps the entry whole and removes its staging file when the rename fails", () => {
    write(earlier());
    fault.renameFails = true;
    expect(refreshAutostartName(entry())).toBe(false);
    expect(read()).toBe(earlier());
    expect(readdirSync(join(configDir, "autostart"))).toEqual(["encephalon.desktop"]);
  });

  const turnedOff = earlier().replace("enabled=true", "enabled=false");
  const edited = earlier().replace("Name=Infinitary", "Name=Mine");
  it.each([
    ["turned off by the desktop", () => write(turnedOff), turnedOff],
    ["rewritten by the person", () => write(edited), edited],
    ["removed", () => rmSync(autostartPath(entry())), undefined],
  ])(
    "leaves an entry %s after the rewrite was staged exactly as that change left it",
    (_, change, left) => {
      write(earlier());
      fault.afterStaged = change;
      expect(refreshAutostartName(entry())).toBe(false);
      fault.afterStaged = undefined;
      expect(existsSync(autostartPath(entry()))).toBe(left !== undefined);
      if (left !== undefined) expect(read()).toBe(left);
      expect(readdirSync(join(configDir, "autostart")).filter((f) => f.endsWith(".tmp"))).toEqual(
        [],
      );
    },
  );
});

// A launch refreshes the entry only on the person's own data folder: a normal window or command,
// including a window beside a running command (the app names the entry for the folder's kind,
// not for the window's profile), and never a disposable profile, named by a switch or a setting.
describe("which launches refresh the startup entry", () => {
  it.each([
    ["a normal launch", { autostartName: "encephalon" }, true],
    ["a normal window beside a running command", { autostartName: "encephalon" }, true],
    ["a launch isolated by a setting", { isolatedUserDataDir: "/tmp/throwaway" }, false],
    ["a launch on a --user-data-dir switch", {}, false],
    [
      "an isolated launch that also names an entry",
      { autostartName: "encephalon", isolatedUserDataDir: "/tmp/throwaway" },
      false,
    ],
  ])("%s", (_, launch, refreshes) => {
    expect(refreshesAutostart(launch)).toBe(refreshes);
  });
});

// The programs the real Linux builds start, read from the published 0.1.2 files: the Ubuntu and
// Fedora packages' launcher in the install folder, an AppImage under its published name, and
// an AppImage kept in a folder whose name holds a space, which Exec must quote.
describe.each([
  [
    "the deb and rpm launcher",
    ["/opt/encephalon/resources/launcher/encephalon"],
    "/opt/encephalon/resources/launcher/encephalon",
  ],
  [
    "an AppImage",
    ["/home/person/Applications/encephalon-0.1.2-linux-x86_64.AppImage"],
    "/home/person/Applications/encephalon-0.1.2-linux-x86_64.AppImage",
  ],
  [
    "an AppImage in a folder with a space",
    ["/home/person/My Apps/encephalon-0.1.2-linux-x86_64.AppImage"],
    '"/home/person/My Apps/encephalon-0.1.2-linux-x86_64.AppImage"',
  ],
] as const)("the entry for %s", (_, program, historicalExec) => {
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
      `Exec=${historicalExec}`,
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
