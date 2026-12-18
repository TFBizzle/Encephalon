import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { chooseUserDataDir } from "../src/main/userDataDir";
import { loadYamlFile } from "./helpers/releaseWorkflows";
import { INSTALLED } from "./windows/windowsMachine";

// The ask: the installed Windows journeys find this project's own install, so
// the program, Start menu entry, process, installer and data folder they look
// for are the names the Windows installer gives them. A journey that looks for
// another name finds no install on the PC it installed on.

type WinConfig = {
  extends: string;
  win: { executableName: string };
  nsis: { shortcutName: string; artifactName: string; uninstallDisplayName?: string };
};
const win = loadYamlFile("electron-builder.win.yml") as WinConfig;
const shared = loadYamlFile(win.extends.replace(/^\.\//, "")) as { productName: string };

describe("the names the Windows journeys look for", () => {
  it("are the program and its processes' name the installer puts in the install folder", () => {
    expect(INSTALLED.program).toBe(`${win.win.executableName}.exe`);
  });

  it("are the Start menu entry the installer makes", () => {
    expect(INSTALLED.startMenu).toBe(win.nsis.shortcutName);
  });

  it("start the removal entry, which electron-builder names after the product and its version", () => {
    // electron-builder's own removal name, "${productName} ${version}", holds while the config names none.
    expect(win.nsis.uninstallDisplayName).toBeUndefined();
    expect(INSTALLED.removal).toBe(shared.productName);
  });

  it("are a version's installer file", () => {
    const version = "0.0.1-alpha.2";
    const named = win.nsis.artifactName
      .replace(/\$\{version\}/, version)
      .replace(/\$\{arch\}/, "x64")
      .replace(/\$\{ext\}/, "exe");
    expect(INSTALLED.installer(version)).toBe(named);
  });

  it("are the data folder the installed release opens in this person's roaming application data", () => {
    const appData = "C:\\Users\\Ada Lovelace\\AppData\\Roaming";
    const choice = chooseUserDataDir({
      packaged: true,
      env: {},
      hasUserDataDirSwitch: false,
      appData,
      // The installer packs the project's own package.json; the release's config stamps no flavor on it.
      readAppPackageJson: () => readFileSync(join(__dirname, "..", "package.json"), "utf8"),
    });
    expect(choice).toEqual({
      kind: "flavor",
      flavor: "release",
      dir: join(appData, INSTALLED.dataFolder),
    });
  });
});
