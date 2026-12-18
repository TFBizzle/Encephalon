import { readdirSync, readFileSync } from "node:fs";
import { basename, join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  ALLOW_UPDATES,
  ALLOW_UPDATES_LINE,
  DISALLOW_UPDATES_LINE,
  ROOT_UPDATER,
} from "./passwordFreeUpdates";

// Intent (ENCE-185): Encephalon's password-free updates name Encephalon's own
// updater and allowing command, the files its Linux packages install, never
// official Infinitary's.
const root = join(__dirname, "../..");
const updaterDir = join(root, "packaging/linux/updater");

/** The value a packaged script assigns to one of its own paths. */
const assignedPath = (script: string, name: "UPDATER" | "SELF") => {
  const line = readFileSync(join(updaterDir, script), "utf8")
    .split("\n")
    .find((text) => text.startsWith(`${name}=`));
  return line?.slice(name.length + 1);
};

describe("password-free updates name Encephalon's own files", () => {
  it("point the updater and its allowing command at the Encephalon package folder", () => {
    expect(ROOT_UPDATER).toBe("/opt/encephalon/resources/updater/encephalon-update");
    expect(ALLOW_UPDATES).toBe("/opt/encephalon/resources/updater/encephalon-allow-updates");
  });

  it("gives the on and off lines a person runs at the computer", () => {
    expect(ALLOW_UPDATES_LINE).toBe(
      "sudo /opt/encephalon/resources/updater/encephalon-allow-updates on",
    );
    expect(DISALLOW_UPDATES_LINE).toBe(
      "sudo /opt/encephalon/resources/updater/encephalon-allow-updates off",
    );
  });

  it("matches the paths the packaged allowing command installs and reads", () => {
    expect(assignedPath("encephalon-allow-updates", "UPDATER")).toBe(ROOT_UPDATER);
    expect(assignedPath("encephalon-allow-updates", "SELF")).toBe(ALLOW_UPDATES);
  });

  it("ships exactly the two files those paths name", () => {
    expect(readdirSync(updaterDir).sort()).toEqual(
      [basename(ROOT_UPDATER), basename(ALLOW_UPDATES)].sort(),
    );
  });
});
