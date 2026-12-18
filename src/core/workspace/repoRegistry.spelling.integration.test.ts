import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import { hostEnv } from "../hostEnv";
import { openInMemoryDatabase } from "../storage/db";
import { windowsPowerShell } from "../storage/ownerOnly";
import { git } from "./git";
import { RepoRegistry } from "./repoRegistry";

// This file chains real git and is not about the utility-QoS clamp, so what
// the product spawns runs at this run's own priority (tests/helpers/unclampedQos.ts).
vi.mock("../utilityQos", async (importOriginal) =>
  (await import("../../../tests/helpers/unclampedQos")).unclampedQos(importOriginal),
);

/**
 * A git project's folder given by another spelling of its path, such as a
 * folder named in other letter case or, on Windows, by an 8.3 short name
 * (ENCE-333: GitHub's hosted Windows names its temporary folder
 * C:\Users\RUNNER~1\...), is the folder git names the checkout's top: adding
 * it adds that folder, and once it is added any spelling answers that project
 * (docs/fleet.md, "A folder inside a git checkout").
 */

let db: ReturnType<typeof openInMemoryDatabase>;
let registry: RepoRegistry;

beforeEach(() => {
  const home = scratchDir("infinitary-git-home-");
  vi.stubEnv("HOME", home);
  vi.stubEnv("GIT_CONFIG_GLOBAL", join(home, ".gitconfig"));
  vi.stubEnv("GIT_CONFIG_NOSYSTEM", "1");
  db = openInMemoryDatabase();
  registry = new RepoRegistry(db, scratchDir("infinitary-fleet-"));
});

afterEach(() => {
  db.close();
  vi.unstubAllEnvs();
});

/** A git checkout named Meter in a scratch folder, by the path the file system keeps. */
async function checkout(prefix: string): Promise<{ parent: string; saved: string }> {
  const parent = realpathSync.native(scratchDir(prefix));
  const saved = join(parent, "Meter");
  mkdirSync(saved);
  await git(saved, ["init", "-q", "-b", "main"]);
  return { parent, saved };
}

function projects() {
  return registry.list().filter((repo) => repo.kind === "project");
}

// A Mac's and a Windows PC's file systems fold letter case by default; Linux's do not.
describe.runIf(process.platform === "darwin" || process.platform === "win32")(
  "a git project's folder named in other letter case",
  () => {
    // Several real git commands a case, each slower to start on Windows than on a Mac.
    const BUDGET = 15_000;

    async function otherCase(): Promise<{ typed: string; saved: string }> {
      const { parent, saved } = await checkout("infinitary-letter-case-");
      const typed = join(parent, "meter");
      expect(existsSync(typed), `${parent} keeps letter case apart`).toBe(true);
      return { typed, saved };
    }

    it(
      "is added as a project of its own",
      async () => {
        const { typed } = await otherCase();
        expect(await registry.check({ kind: "adopt", path: typed })).not.toHaveProperty("existing");
        const added = await registry.setup({ kind: "adopt", path: typed });
        expect(added).toMatchObject({ created: true, repo: { path: typed } });
        expect(projects()).toHaveLength(1);
      },
      BUDGET,
    );

    it(
      "answers the project already added there",
      async () => {
        const { typed, saved } = await otherCase();
        const { repo } = await registry.setup({ kind: "adopt", path: saved });
        const atSaved = { id: repo.id, path: saved };
        expect(await registry.check({ kind: "adopt", path: typed })).toMatchObject({
          existing: atSaved,
        });
        expect(await registry.setup({ kind: "adopt", path: typed })).toMatchObject({
          created: false,
          repo: atSaved,
        });
        expect(projects()).toMatchObject([atSaved]);
      },
      BUDGET,
    );
  },
);

/** The folder as Windows' own 8.3 short names spell it, read from Windows itself. */
function shortPath(folder: string): string {
  const ran = spawnSync(
    windowsPowerShell(),
    [
      "-NoProfile",
      "-NonInteractive",
      "-Command",
      "[Console]::Out.Write((New-Object -ComObject Scripting.FileSystemObject).GetFolder($env:FOLDER).ShortPath)",
    ],
    { env: hostEnv({ FOLDER: folder }), encoding: "utf8" },
  );
  if (ran.status !== 0) throw new Error(`Windows read no short name for ${folder}: ${ran.stderr}`);
  return ran.stdout;
}

describe.runIf(process.platform === "win32")(
  "a git project's folder named by its 8.3 short name",
  () => {
    // A hosted runner's first Windows PowerShell start has taken over five seconds.
    const BUDGET = 60_000;

    /** The checkout under its parent's short name, as a temporary folder in a long account's profile reads. */
    async function shortName(): Promise<{ typed: string; saved: string }> {
      const { parent, saved } = await checkout("infinitary-short-name-");
      const short = shortPath(parent);
      expect(short, `Windows keeps no 8.3 short name along ${parent}`).not.toBe(parent);
      return { typed: join(short, "Meter"), saved };
    }

    it(
      "is added as a project of its own",
      async () => {
        const { typed } = await shortName();
        expect(await registry.check({ kind: "adopt", path: typed })).not.toHaveProperty("existing");
        const added = await registry.setup({ kind: "adopt", path: typed });
        expect(added).toMatchObject({ created: true, repo: { path: typed } });
        expect(projects()).toHaveLength(1);
      },
      BUDGET,
    );

    it(
      "answers the project already added there by its long name",
      async () => {
        const { typed, saved } = await shortName();
        const { repo } = await registry.setup({ kind: "adopt", path: saved });
        const atSaved = { id: repo.id, path: saved };
        expect(await registry.check({ kind: "adopt", path: typed })).toMatchObject({
          existing: atSaved,
        });
        expect(await registry.setup({ kind: "adopt", path: typed })).toMatchObject({
          created: false,
          repo: atSaved,
        });
        expect(projects()).toMatchObject([atSaved]);
      },
      BUDGET,
    );
  },
);
