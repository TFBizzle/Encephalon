import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { scratchDir } from "./helpers/scratchDirs";

/**
 * Snapshots of Infinitary's record hold its sign-ins, so they stay inside an encrypted disk image
 * (docs/encephalon/1-overview.md, "Backups"; ENCE-85's security review found three of them in a plain
 * folder any program of the account could copy). These run `scripts/encephalon/backup-now.sh` under a
 * scratch home with macOS's own `hdiutil`, which is why they need a Mac.
 */

const script = join(__dirname, "..", "scripts", "encephalon", "backup-now.sh");
const isMac = process.platform === "darwin";
const PASSPHRASE = "scratch passphrase 41";
const SIGN_IN = '{"token":"stand-in-sign-in-7c1e"}';

type Home = { home: string; record: string; image: string; plain: string };

function scratchHome(): Home {
  const home = scratchDir("encephalon-backup-");
  const record = join(home, "Library", "Application Support", "infinitary");
  mkdirSync(join(record, "knowledge"), { recursive: true });
  mkdirSync(join(record, "accounts"));
  writeFileSync(join(record, "accounts", "github.json"), SIGN_IN);
  for (const db of [join(record, "firstmate.db"), join(record, "knowledge", "knowledge.db")]) {
    const made = spawnSync("sqlite3", [
      db,
      "create table kept(k text); insert into kept values('ENCE-85');",
    ]);
    expect(made.status).toBe(0);
  }
  mkdirSync(join(home, "tmp"));
  return {
    home,
    record,
    image: join(home, "Encephalon-backups.sparsebundle"),
    plain: join(home, "Encephalon-backups"),
  };
}

function run(at: Home, args: string[], passphrase = PASSPHRASE) {
  return spawnSync("bash", [script, ...args], {
    input: `${passphrase}\n`,
    encoding: "utf8",
    env: { PATH: "/usr/bin:/bin:/usr/sbin:/sbin", HOME: at.home, TMPDIR: join(at.home, "tmp") },
  });
}

/** Every file's content under the opened image, by its path inside it, and each path group or others may reach. */
function readImage(
  at: Home,
  passphrase: string,
): { status: number | null; files: Record<string, string>; shared: string[] } {
  const mount = join(at.home, "opened");
  mkdirSync(mount, { recursive: true });
  const opened = spawnSync(
    "hdiutil",
    [
      "attach",
      "-quiet",
      "-stdinpass",
      "-nobrowse",
      "-owners",
      "on",
      "-mountpoint",
      mount,
      at.image,
    ],
    {
      input: passphrase,
    },
  );
  const files: Record<string, string> = {};
  const shared: string[] = [];
  if (opened.status === 0) {
    try {
      for (const entry of readdirSync(mount, { recursive: true, withFileTypes: true })) {
        const path = join(entry.parentPath, entry.name);
        if (path.includes(".fseventsd")) continue;
        if (statSync(path).mode & 0o077) shared.push(path.slice(mount.length + 1));
        if (entry.isFile()) files[path.slice(mount.length + 1)] = readFileSync(path, "latin1");
      }
    } finally {
      spawnSync("hdiutil", ["detach", "-quiet", "-force", mount]);
    }
  }
  return { status: opened.status, files, shared };
}

/** Whether any file under `folder` holds `text`, the image's own encrypted bands included. */
function holdsPlain(folder: string, text: string): string[] {
  return readdirSync(folder, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name))
    .filter((path) => readFileSync(path, "latin1").includes(text));
}

describe.skipIf(!isMac)("Encephalon's record backup", () => {
  it("refuses to take a snapshot while no encrypted image exists, and writes nothing", () => {
    const at = scratchHome();
    const taken = run(at, []);
    expect(taken.status).toBe(1);
    expect(taken.stderr).toContain("no encrypted image");
    expect(readdirSync(at.home).sort()).toEqual(["Library", "tmp"]);
  });

  it("seals a plain snapshot folder into the image and deletes the plain copy", {
    timeout: 30_000,
  }, () => {
    const at = scratchHome();
    const old = join(at.plain, "infinitary-2026-12-15-181139", "infinitary");
    mkdirSync(old, { recursive: true });
    writeFileSync(join(old, "github.json"), SIGN_IN);

    const sealed = run(at, ["--seal"]);
    expect(sealed.stderr).toBe("");
    expect(sealed.status).toBe(0);

    expect(existsSync(at.plain)).toBe(false);
    expect(holdsPlain(at.image, "stand-in-sign-in")).toEqual([]);
    expect(readImage(at, "another passphrase").status).not.toBe(0);
    const inside = readImage(at, PASSPHRASE);
    expect(inside.files).toEqual({
      "infinitary-2026-12-15-181139/infinitary/github.json": SIGN_IN,
    });
    // ENCE-87: an unfinished snapshot's folder stood at 0755, as this one's does before it is sealed.
    expect(inside.shared).toEqual([]);
  });

  it("writes a snapshot only inside the image and leaves the image closed", {
    timeout: 30_000,
  }, () => {
    const at = scratchHome();
    expect(run(at, ["--seal"]).status).toBe(1);
    mkdirSync(at.plain);
    expect(run(at, ["--seal"]).status).toBe(0);

    expect(run(at, ["baseline"], "another passphrase").status).toBe(5);
    const taken = run(at, ["baseline"]);
    expect(taken.stderr).toBe("");
    expect(taken.status).toBe(0);

    expect(readdirSync(join(at.home, "tmp"))).toEqual([]);
    expect(readdirSync(at.home).sort()).toEqual([
      "Encephalon-backups.sparsebundle",
      "Library",
      "tmp",
    ]);
    expect(holdsPlain(at.image, "stand-in-sign-in")).toEqual([]);
    const { files, shared } = readImage(at, PASSPHRASE);
    expect(shared).toEqual([]);
    expect(files["baseline/infinitary/accounts/github.json"]).toBe(SIGN_IN);
    expect(Object.keys(files).sort()).toEqual([
      "baseline/RESTORE.md",
      "baseline/SHA256SUMS.txt",
      "baseline/SNAPSHOT-MANIFEST.txt",
      "baseline/infinitary/accounts/github.json",
      "baseline/infinitary/firstmate.db",
      "baseline/infinitary/knowledge/knowledge.db",
    ]);
  });
});
