// What Encephalon's Ubuntu and Fedora install and removal scripts do with the
// command links on everyone's search path (docs/linux-packages.md, "Your own
// command"): an upgrade from 0.1.0 frees Infinitary's command names, a
// removal takes away every link into Encephalon's folder, and nothing another
// app or a person put at those paths is ever taken (the captain's direction
// that one app never takes or misdirects the other's command).
//
// A bounded check on the real scripts: each runs, rendered as electron-builder
// renders it, in a scratch folder standing in for the filesystem's root, for
// every argument dpkg and rpm pass it and every pair of states the three paths
// can be in, against outcomes worked out from those rules.

import { spawnSync } from "node:child_process";
import {
  accessSync,
  constants,
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  readlinkSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { delimiter, dirname, join } from "node:path";
import { describe, expect, it } from "vitest";
import { loadYamlFile } from "./helpers/releaseWorkflows";
import { scratchDir } from "./helpers/scratchDirs";

const AFTER_INSTALL = "packaging/linux/scripts/after-install.tpl";
const AFTER_REMOVE = "packaging/linux/scripts/after-remove.tpl";

const linuxConfig = loadYamlFile("electron-builder.linux.yml") as {
  productName: string;
  linux: { executableName: string };
  deb: { afterInstall: string; afterRemove: string };
  rpm: { afterInstall: string; afterRemove: string };
};
const PACKAGE_FOLDER = `/opt/${linuxConfig.productName}`;
const INFINITARY_FOLDER = "/opt/infinitary";

const COMMANDS = ["encephalon-axi", "infinitary-axi", "infinitary-inbox-axi"] as const;
type Command = (typeof COMMANDS)[number];
const OWN_COMMAND: Command = "encephalon-axi";

// What the package ships in its command folder, read from the source it is
// built from: encephalon-axi and, as its old name, infinitary-inbox-axi.
const SHIPPED = new Set(COMMANDS.filter((name) => existsSync(join("resources/axi-bin", name))));

const STATES = [
  "absent",
  "this package's link, its file there",
  "this package's link, its file gone",
  "Infinitary's link, its file there",
  "Infinitary's link, its file gone",
  "a file of the person's own",
  "a link elsewhere",
  "a link into another folder whose name begins with this package's",
] as const;
type State = (typeof STATES)[number];
type Layout = Record<Command, State>;

type Seen = { kind: "absent" } | { kind: "link"; to: string } | { kind: "file"; text: string };

// dpkg runs postinst with configure and the version it upgrades from, if any,
// and postrm with remove, purge, or upgrade and the version replacing it; rpm
// runs %post with 1 on an install and 2 on an upgrade, and %postun with 0 on a
// removal and 1 when an upgrade takes the old package away.
const INSTALLS = [
  { package: "deb", args: ["configure"] },
  { package: "deb", args: ["configure", "0.1.0"] },
  { package: "rpm", args: ["1"] },
  { package: "rpm", args: ["2"] },
] as const;
const REMOVALS = [
  { package: "deb", args: ["remove"], removal: true },
  { package: "deb", args: ["purge"], removal: true },
  { package: "deb", args: ["upgrade", "0.1.3"], removal: false },
  { package: "rpm", args: ["0"], removal: true },
  { package: "rpm", args: ["1"], removal: false },
] as const;

// Every pair of states for every two of the three paths, in 64 layouts:
// the first path in state a, the second in b and the third in a + b, all
// modulo the eight states.
const LAYOUTS: Layout[] = STATES.flatMap((first, a) =>
  STATES.map((second, b) => ({
    "encephalon-axi": first,
    "infinitary-axi": second,
    "infinitary-inbox-axi": stateAt(a + b),
  })),
);

function stateAt(index: number): State {
  const state = STATES[index % STATES.length];
  if (state === undefined) throw new Error(`no state at ${index}`);
  return state;
}

function onPath(name: string): string {
  for (const dir of (process.env.PATH ?? "").split(delimiter)) {
    const candidate = join(dir, name);
    try {
      accessSync(candidate, constants.X_OK);
      return candidate;
    } catch {}
  }
  throw new Error(`${name} is not on this computer's search path`);
}

const BASH = onPath("bash");

// One case's 64 runs take about 1.3 s on a Mac mini.
const BUDGET_MS = 15_000;

// The scripts run with only these on their search path. update-alternatives,
// AppArmor's tools, runuser and the desktop databases are left out, so a run
// takes the branches that touch nothing outside the scratch folder: present,
// and run as root, they would change the computer itself.
function standIns(root: string): string {
  const bin = join(root, "stand-in-bin");
  mkdirSync(bin);
  for (const name of ["chmod", "ln", "readlink", "rm"]) symlinkSync(onPath(name), join(bin, name));
  return bin;
}

// electron-builder 26.15.3 fills each ${name} it knows and refuses any other
// (FpmTarget's writeConfigFile).
function render(template: string): string {
  const values: Record<string, string> = {
    executable: linuxConfig.linux.executableName,
    sanitizedProductName: linuxConfig.productName,
    productFilename: linuxConfig.productName,
  };
  return readFileSync(template, "utf8").replace(/\$\{([a-zA-Z]+)\}/g, (_, name: string) => {
    const value = values[name];
    if (value === undefined)
      throw new Error(`${template} names \${${name}}, which electron-builder refuses`);
    return value;
  });
}

// Every absolute path under /usr, /opt and /etc moves into the scratch root,
// so the run reads and writes only there. A path written any other way, such
// as built from a variable, would reach the real computer, so the run refuses
// a script still naming one outside a comment.
function relocate(script: string, root: string): string {
  const moved = script.replace(/(?<=^|[\s'"=`(])\/(?=(?:usr|opt|etc)\/)/gm, `${root}/`);
  const unmoved = moved
    .split("\n")
    .filter((line) => !line.trimStart().startsWith("#"))
    .filter((line) => /(?<![\w.~-])\/(?:usr|opt|etc)\b/.test(line.replaceAll(`${root}/`, "")));
  expect(unmoved, "lines naming a system path the scratch root did not take").toEqual([]);
  return moved;
}

function place(root: string, name: Command, state: State): void {
  const link = join(root, "usr/bin", name);
  const target = (folder: string) => join(root, folder, "resources/axi-bin", name);
  const ensure = (file: string) => {
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, `#!/bin/sh\n# ${file}\n`, { mode: 0o755 });
  };
  switch (state) {
    case "absent":
      break;
    case "this package's link, its file there":
      ensure(target(PACKAGE_FOLDER));
      symlinkSync(target(PACKAGE_FOLDER), link);
      break;
    case "this package's link, its file gone":
      rmSync(target(PACKAGE_FOLDER), { force: true });
      symlinkSync(target(PACKAGE_FOLDER), link);
      break;
    case "Infinitary's link, its file there":
      ensure(target(INFINITARY_FOLDER));
      symlinkSync(target(INFINITARY_FOLDER), link);
      break;
    case "Infinitary's link, its file gone":
      symlinkSync(target(INFINITARY_FOLDER), link);
      break;
    case "a file of the person's own":
      writeFileSync(link, `#!/bin/sh\necho "${name}, my own"\n`, { mode: 0o755 });
      break;
    case "a link elsewhere":
      ensure(join(root, "usr/local/lib", name));
      symlinkSync(join(root, "usr/local/lib", name), link);
      break;
    case "a link into another folder whose name begins with this package's":
      ensure(target(`${PACKAGE_FOLDER}-alpha`));
      symlinkSync(target(`${PACKAGE_FOLDER}-alpha`), link);
      break;
  }
}

// The installed package as its scripts find it: the command folder, the
// launcher and the sandbox helper, with each path in its layout's state.
function install(root: string, layout: Layout): void {
  for (const name of SHIPPED) {
    mkdirSync(join(root, PACKAGE_FOLDER, "resources/axi-bin"), { recursive: true });
    writeFileSync(join(root, PACKAGE_FOLDER, "resources/axi-bin", name), "#!/bin/sh\n", {
      mode: 0o755,
    });
  }
  mkdirSync(join(root, PACKAGE_FOLDER, "resources/launcher"), { recursive: true });
  writeFileSync(
    join(root, PACKAGE_FOLDER, "resources/launcher", linuxConfig.linux.executableName),
    "#!/bin/sh\n",
    {
      mode: 0o755,
    },
  );
  writeFileSync(join(root, PACKAGE_FOLDER, "chrome-sandbox"), "", { mode: 0o755 });
  mkdirSync(join(root, "usr/bin"), { recursive: true });
  for (const name of COMMANDS) place(root, name, layout[name]);
}

function see(root: string, name: Command): Seen {
  const path = join(root, "usr/bin", name);
  let stat: ReturnType<typeof lstatSync>;
  try {
    stat = lstatSync(path);
  } catch {
    return { kind: "absent" };
  }
  if (stat.isSymbolicLink()) return { kind: "link", to: readlinkSync(path) };
  return { kind: "file", text: readFileSync(path, "utf8") };
}

const leadsHere = (state: State) => state.startsWith("this package's link");

function run(template: string, args: readonly string[], layout: Layout, dir: string) {
  // The scripts list some paths unquoted, so a space in the root would split them.
  if (/\s/.test(dir)) throw new Error(`the scratch root ${dir} holds a space`);
  mkdirSync(dir, { recursive: true });
  install(dir, layout);
  const before = Object.fromEntries(COMMANDS.map((name) => [name, see(dir, name)])) as Record<
    Command,
    Seen
  >;
  const script = join(dir, "script.sh");
  writeFileSync(script, relocate(render(template), dir));
  const answer = spawnSync(BASH, [script, ...args], {
    encoding: "utf8",
    env: { PATH: standIns(dir) },
  });
  const after = Object.fromEntries(COMMANDS.map((name) => [name, see(dir, name)])) as Record<
    Command,
    Seen
  >;
  return { before, after, answer };
}

describe("Encephalon's Ubuntu and Fedora command links (docs/linux-packages.md, 'Your own command')", () => {
  it("are the scripts both packages run", () => {
    for (const pkg of [linuxConfig.deb, linuxConfig.rpm]) {
      expect(pkg.afterInstall).toBe(AFTER_INSTALL);
      expect(pkg.afterRemove).toBe(AFTER_REMOVE);
    }
  });

  it.each(INSTALLS)(
    "the $package install script given $args frees Infinitary's command names, links encephalon-axi and keeps another's path, for every pair of path states",
    ({ args }) => {
      const root = scratchDir("linux-command-links-");
      const own = (dir: string): Seen => ({
        kind: "link",
        to: join(dir, PACKAGE_FOLDER, "resources/axi-bin", OWN_COMMAND),
      });
      const wrong: unknown[] = [];
      LAYOUTS.forEach((layout, index) => {
        const dir = join(root, `case-${index}`);
        const { before, after, answer } = run(AFTER_INSTALL, args, layout, dir);
        const expected = Object.fromEntries(
          COMMANDS.map((name) => {
            const state = layout[name];
            if (name === OWN_COMMAND) {
              const free = state === "absent" || leadsHere(state);
              return [name, free ? own(dir) : before[name]];
            }
            return [name, leadsHere(state) ? { kind: "absent" } : before[name]];
          }),
        );
        if (answer.status !== 0 || JSON.stringify(after) !== JSON.stringify(expected)) {
          wrong.push({ layout, status: answer.status, stderr: answer.stderr, after, expected });
        }
      });
      expect(wrong).toEqual([]);
    },
    BUDGET_MS,
  );

  it.each(REMOVALS)(
    "the $package removal script given $args takes away only the links into this package's folder, and only on a removal, for every pair of path states",
    ({ args, removal }) => {
      const root = scratchDir("linux-command-links-");
      const wrong: unknown[] = [];
      LAYOUTS.forEach((layout, index) => {
        const dir = join(root, `case-${index}`);
        const { before, after, answer } = run(AFTER_REMOVE, args, layout, dir);
        const expected = Object.fromEntries(
          COMMANDS.map((name) => [
            name,
            removal && leadsHere(layout[name]) ? { kind: "absent" } : before[name],
          ]),
        );
        if (answer.status !== 0 || JSON.stringify(after) !== JSON.stringify(expected)) {
          wrong.push({ layout, status: answer.status, stderr: answer.stderr, after, expected });
        }
      });
      expect(wrong).toEqual([]);
    },
    BUDGET_MS,
  );
});
