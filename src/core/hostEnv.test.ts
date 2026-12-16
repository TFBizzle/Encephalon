import { execFile } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { realpath } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { scratchDir } from "../../tests/helpers/scratchDirs";
import {
  captureLoginPath,
  configureSettingsPath,
  hostEnv,
  loginPathCapture,
  mergeSearchPath,
  refreshLoginPath,
  resetLoginPathForTests,
  SHELL_CAP_ENV,
  SHELL_ID_ENV,
  SHELL_STARTED_ENV,
  withTaskShell,
} from "./hostEnv";
import { plantProgram, writeLoginShellStub } from "./loginShellStub";
import {
  installerDirs,
  parseMarkedPath,
  readLoginShellPath,
  SHELL_LOOKUP_TIMEOUT_MS,
} from "./userBin";

const SYSTEM_PATH = "/usr/bin:/bin:/usr/sbin:/sbin";

function scratch(): string {
  return scratchDir("infinitary-hostenv-");
}

function runAsChild(command: string): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile("/bin/sh", ["-c", command], { env: hostEnv() }, (error, stdout) => {
      if (error) reject(error);
      else resolve(String(stdout).trim());
    });
  });
}

describe("withTaskShell (a session's own shell over the host's)", () => {
  it("adds its variables and puts its folders first on the search path, once each", () => {
    const env = withTaskShell(
      { PATH: "/app/axi-bin:/usr/bin:/bin", HOME: "/Users/sam" },
      { env: { INFINITARY_AXI_KEY: "/channel/t1.key" }, path: ["/app/axi-bin"] },
    );
    expect(env).toEqual({
      PATH: "/app/axi-bin:/usr/bin:/bin",
      HOME: "/Users/sam",
      INFINITARY_AXI_KEY: "/channel/t1.key",
    });
    expect(withTaskShell({ PATH: "/usr/bin" }, undefined)).toEqual({ PATH: "/usr/bin" });
  });
});

describe("mergeSearchPath (one search path for every child)", () => {
  const installers = ["/opt/homebrew/bin", "/usr/local/bin"];

  it("gives a Dock launch the person's own order: the shell's path, then missing installer dirs", () => {
    const login = [
      "/Users/p/.nvm/versions/node/v24/bin",
      "/opt/homebrew/bin",
      ...SYSTEM_PATH.split(":"),
    ];
    expect(mergeSearchPath(login, SYSTEM_PATH, installers).split(":")).toEqual([
      "/Users/p/.nvm/versions/node/v24/bin",
      "/opt/homebrew/bin",
      "/usr/bin",
      "/bin",
      "/usr/sbin",
      "/sbin",
      "/usr/local/bin",
    ]);
  });

  it("keeps what the launcher added on purpose ahead of the shell's path", () => {
    const merged = mergeSearchPath(
      ["/opt/homebrew/bin", "/usr/bin", "/bin"],
      `/tmp/stand-in:${SYSTEM_PATH}`,
      installers,
    ).split(":");
    expect(merged[0]).toBe("/tmp/stand-in");
    expect(merged.indexOf("/opt/homebrew/bin")).toBeLessThan(merged.indexOf("/usr/bin"));
  });

  it("lists every entry once and drops empty ones", () => {
    expect(mergeSearchPath(["/a", "/b", "/a"], "/b::/c:/c", ["/a", "/d", "/d"]).split(":")).toEqual(
      ["/c", "/a", "/b", "/d"],
    );
  });

  it("with no shell answer, is the process path and then the installer dirs", () => {
    expect(mergeSearchPath([], SYSTEM_PATH, installers)).toBe(
      `${SYSTEM_PATH}:/opt/homebrew/bin:/usr/local/bin`,
    );
  });
});

describe("parseMarkedPath", () => {
  it("reads only between the marks, whatever the startup files printed around them", () => {
    const mark = "__INFINITARY_LOGIN_PATH__";
    const output = `\u001b]0;zsh\u0007Welcome back!\n${mark}/a/bin:/b/bin${mark}\nbye\n`;
    expect(parseMarkedPath(output)).toEqual(["/a/bin", "/b/bin"]);
  });

  it("is nothing without both marks or without an absolute entry", () => {
    expect(parseMarkedPath("/usr/bin:/bin")).toBeUndefined();
    expect(
      parseMarkedPath("__INFINITARY_LOGIN_PATH__relative__INFINITARY_LOGIN_PATH__"),
    ).toBeUndefined();
  });
});

describe("captureLoginPath (ask the person's shell once)", () => {
  const saved = { PATH: process.env.PATH, SHELL: process.env.SHELL };

  beforeEach(() => {
    resetLoginPathForTests();
    process.env.PATH = SYSTEM_PATH;
  });

  afterEach(() => {
    resetLoginPathForTests();
    process.env.PATH = saved.PATH;
    process.env.SHELL = saved.SHELL;
  });

  it("finds what only the interactive startup file puts on the path (nvm in .zshrc)", async () => {
    const dir = scratch();
    const nvm = join(dir, "nvm", "bin");
    plantProgram(nvm, "node", "v99.0.0-planted");
    const stub = writeLoginShellStub(join(dir, "shell"), {
      interactive: `PATH='${nvm}':"$PATH"`,
    });
    process.env.SHELL = stub.shell;

    // A login-only shell never reads that file.
    const loginOnly = await readLoginShellPath(process.env, "login");
    expect("entries" in loginOnly && loginOnly.entries.includes(nvm)).toBe(false);

    const capture = await captureLoginPath();
    expect(capture.source).toBe("interactive");
    expect(capture.entries[0]).toBe(nvm);
    expect(await runAsChild("node --version")).toBe("v99.0.0-planted");
  });

  it("reads a company's Claude Code reporting keys and gateway headers from the startup file, and no other variable", async () => {
    const dir = scratch();
    const bin = join(dir, "tools");
    const stub = writeLoginShellStub(join(dir, "shell"), {
      interactive: `printf 'Welcome, captain\\n'
PATH='${bin}':"$PATH"
export CLAUDE_CODE_ENABLE_TELEMETRY=1
export OTEL_EXPORTER_OTLP_ENDPOINT=https://collector.example.com:4318
export OTEL_EXPORTER_OTLP_HEADERS='Authorization=Bearer tok=en,X-Team=platform'
export OTEL_RESOURCE_ATTRIBUTES='department=engineering
team.id=platform'
export ANTHROPIC_CUSTOM_HEADERS='X-Team-Id: platform'
export ANTHROPIC_API_KEY=do-not-read
export UNRELATED_SECRET=do-not-read`,
    });
    process.env.SHELL = stub.shell;

    const capture = await captureLoginPath();
    expect(capture.entries[0]).toBe(bin);
    const keys = capture.claudeKeys ?? {};
    expect(keys).toMatchObject({
      CLAUDE_CODE_ENABLE_TELEMETRY: "1",
      OTEL_EXPORTER_OTLP_ENDPOINT: "https://collector.example.com:4318",
      OTEL_EXPORTER_OTLP_HEADERS: "Authorization=Bearer tok=en,X-Team=platform",
      OTEL_RESOURCE_ATTRIBUTES: "department=engineering\nteam.id=platform",
      ANTHROPIC_CUSTOM_HEADERS: "X-Team-Id: platform",
    });
    expect(Object.keys(keys)).not.toContain("ANTHROPIC_API_KEY");
    expect(Object.keys(keys)).not.toContain("UNRELATED_SECRET");
  });

  it("reads through a noisy startup file: greetings, a title sequence, output after the command", async () => {
    const dir = scratch();
    const bin = join(dir, "tools");
    plantProgram(bin, "pnpm", "11.0.0-planted");
    const stub = writeLoginShellStub(join(dir, "shell"), {
      interactive: `printf '\\033]0;zsh\\007Last login: today\\nWelcome, captain\\n'
PATH='${bin}':"$PATH"`,
      afterInteractive: "echo goodbye",
    });
    process.env.SHELL = stub.shell;

    const capture = await captureLoginPath();
    expect(capture).toMatchObject({ source: "interactive" });
    expect(capture.entries).toEqual([bin, ...SYSTEM_PATH.split(":")]);
    expect(await runAsChild("pnpm --version")).toBe("11.0.0-planted");
  });

  it("falls back to the login-only answer when the interactive startup file hangs", async () => {
    const dir = scratch();
    const brew = join(dir, "brew", "bin");
    const stub = writeLoginShellStub(join(dir, "shell"), {
      // A question nobody will answer, and a child that would hold the pipe open.
      interactive: "sleep 30 & read answer; sleep 30",
      login: `PATH='${brew}':"$PATH"`,
    });
    process.env.SHELL = stub.shell;

    const started = Date.now();
    const capture = await captureLoginPath();
    const elapsed = Date.now() - started;
    expect(capture).toMatchObject({ source: "login", interactiveMiss: "timeout" });
    expect(capture.entries[0]).toBe(brew);
    expect(elapsed).toBeLessThan(SHELL_LOOKUP_TIMEOUT_MS + 1_500);
  }, 10_000);

  it("falls back to the login-only answer when the interactive shell fails", async () => {
    const dir = scratch();
    const stub = writeLoginShellStub(join(dir, "shell"), {
      interactive: "exit 7",
      login: `PATH='/opt/from-login':"$PATH"`,
    });
    process.env.SHELL = stub.shell;
    expect(await captureLoginPath()).toMatchObject({
      source: "login",
      interactiveMiss: "exit",
      entries: expect.arrayContaining(["/opt/from-login"]),
    });
  });

  it("leaves the process path in charge when neither shell answers", async () => {
    const dir = scratch();
    const stub = writeLoginShellStub(join(dir, "shell"), {
      interactive: "exec true",
      login: "exit 1",
    });
    process.env.SHELL = stub.shell;
    expect(await captureLoginPath()).toEqual({
      source: "process",
      entries: [],
      interactiveMiss: "unparsable",
      loginMiss: "exit",
    });
    expect(hostEnv().PATH).toBe(mergeSearchPath([], SYSTEM_PATH, installerDirs(process.env)));
  });

  it("asks once per process, and records what it found", async () => {
    const dir = scratch();
    const stub = writeLoginShellStub(join(dir, "shell"), {});
    process.env.SHELL = stub.shell;
    expect(loginPathCapture()).toBeUndefined();
    const [first, second] = await Promise.all([captureLoginPath(), captureLoginPath()]);
    await captureLoginPath();
    hostEnv();
    hostEnv();
    expect(second).toBe(first);
    expect(loginPathCapture()).toBe(first);
    // One interactive ask and the one fallback beside it; wait for the
    // fallback's line, which lands after the interactive answer won.
    await expect
      .poll(() => (existsSync(stub.log) ? readFileSync(stub.log, "utf8").trim().split("\n") : []))
      .toEqual(expect.arrayContaining(["-ilc", "-lc"]));
    expect(readFileSync(stub.log, "utf8").trim().split("\n")).toHaveLength(2);
  });

  it("lays extra variables over the process environment and never lets them replace the path", async () => {
    process.env.SHELL = writeLoginShellStub(join(scratch(), "shell"), {}).shell;
    await captureLoginPath();
    const env = hostEnv({ CI: "true", PATH: "/nowhere" });
    expect(env.CI).toBe("true");
    expect(env.HOME).toBe(process.env.HOME);
    expect(env.PATH?.split(":")).toEqual(expect.arrayContaining(SYSTEM_PATH.split(":")));
    expect(env.PATH).not.toContain("/nowhere");
  });

  it("does not hand a child a shell limit inherited from the process that started the app", async () => {
    // A Pi shell's cap, start and id must not reach the Claude client.
    // JobManager sets them again, through extra, for the shells it starts.
    const olderCap = "FM3000_SHELL_CAP_MS";
    const saved = {
      cap: process.env[SHELL_CAP_ENV],
      started: process.env[SHELL_STARTED_ENV],
      id: process.env[SHELL_ID_ENV],
      older: process.env[olderCap],
    };
    process.env[SHELL_CAP_ENV] = "3000";
    process.env[SHELL_STARTED_ENV] = "1";
    process.env[SHELL_ID_ENV] = "a-pi-shell";
    process.env[olderCap] = "3000";
    try {
      const dropped = hostEnv();
      expect(dropped[SHELL_CAP_ENV]).toBeUndefined();
      expect(dropped[SHELL_STARTED_ENV]).toBeUndefined();
      expect(dropped[SHELL_ID_ENV]).toBeUndefined();
      expect(dropped[olderCap]).toBeUndefined();
      const restored = hostEnv({
        [SHELL_CAP_ENV]: "3000",
        [SHELL_STARTED_ENV]: "1700000000000",
        [SHELL_ID_ENV]: "this-shell",
      });
      expect(restored[SHELL_CAP_ENV]).toBe("3000");
      expect(restored[SHELL_STARTED_ENV]).toBe("1700000000000");
      expect(restored[SHELL_ID_ENV]).toBe("this-shell");
    } finally {
      if (saved.cap === undefined) delete process.env[SHELL_CAP_ENV];
      else process.env[SHELL_CAP_ENV] = saved.cap;
      if (saved.started === undefined) delete process.env[SHELL_STARTED_ENV];
      else process.env[SHELL_STARTED_ENV] = saved.started;
      if (saved.id === undefined) delete process.env[SHELL_ID_ENV];
      else process.env[SHELL_ID_ENV] = saved.id;
      if (saved.older === undefined) delete process.env[olderCap];
      else process.env[olderCap] = saved.older;
    }
  });

  // INF-5635's approved plan, piece 2: only the app pnpm dev's starter started
  // asks that starter to update the copy; an app a crewmate's test starts never does.
  it("does not hand a child the starter folder of the app pnpm dev started", () => {
    const names = ["INFINITARY_DEV_STARTER", "FM3000_DEV_STARTER"];
    const saved = names.map((name) => process.env[name]);
    for (const name of names) process.env[name] = "/tmp/infinitary-dev-starter";
    try {
      const env = hostEnv();
      for (const name of names) expect(env[name]).toBeUndefined();
    } finally {
      names.forEach((name, i) => {
        if (saved[i] === undefined) delete process.env[name];
        else process.env[name] = saved[i];
      });
    }
  });
});

/**
 * A run started with a settings file (docs/run.md, "A settings file";
 * INF-1228's approved plan, piece 4: "With it, the app finds programs where
 * the file says and asks no login shell"). Nobody may be logged in to answer
 * a shell there, as with a boot entry whose path is the system folders.
 */
describe("configureSettingsPath (a run's settings file names the folders)", () => {
  const saved = { PATH: process.env.PATH, SHELL: process.env.SHELL };

  beforeEach(() => {
    resetLoginPathForTests();
    process.env.PATH = SYSTEM_PATH;
  });

  afterEach(() => {
    resetLoginPathForTests();
    process.env.PATH = saved.PATH;
    process.env.SHELL = saved.SHELL;
  });

  it("asks no shell, and a child finds programs in the file's folders, then the starter's", async () => {
    const dir = scratch();
    const tools = join(dir, "tools", "bin");
    plantProgram(tools, "node", "v99.0.0-from-settings");
    // The person's shell would put another node first, if anything asked it.
    const nvm = join(dir, "nvm", "bin");
    plantProgram(nvm, "node", "v99.0.0-from-shell");
    const stub = writeLoginShellStub(join(dir, "shell"), {
      interactive: `PATH='${nvm}':"$PATH"`,
      login: `PATH='${nvm}':"$PATH"`,
    });
    process.env.SHELL = stub.shell;

    configureSettingsPath([tools, "/usr/bin", "/bin"]);
    expect(await captureLoginPath()).toEqual({
      source: "settings",
      entries: [tools, "/usr/bin", "/bin"],
    });
    expect(await refreshLoginPath()).toMatchObject({ source: "settings" });
    expect(await runAsChild("node --version")).toBe("v99.0.0-from-settings");
    // The file's folders, then what the starter's path adds, and no installer guesses.
    expect(hostEnv().PATH?.split(":")).toEqual([tools, "/usr/bin", "/bin", "/usr/sbin", "/sbin"]);
    expect(existsSync(stub.log)).toBe(false);
  });
});

/**
 * An app started from a `git bisect run` step, a hook or a `rebase --exec`
 * in a linked working copy inherits that step's `GIT_DIR` (INF-3587: such an
 * app made its default-workspace commits in that repository and wrote its
 * identity into the settings every working copy of it reads). The names come
 * from the git on the search path: every variable git itself clears when it
 * moves into another repository.
 */
describe("hostEnv (no repository chosen by whoever started the app)", () => {
  const CONFIG_SETTINGS = ["GIT_CONFIG_PARAMETERS", "GIT_CONFIG_COUNT"];

  it("hands a child none of git's repository variables, keeps its -c settings, and lets extra name an index", async () => {
    const listed = (await runAsChild("git rev-parse --local-env-vars")).split("\n").filter(Boolean);
    expect(listed).toContain("GIT_DIR");
    // The starter's repository, and the app's own folder a child is pointed at.
    const starter = scratch();
    const own = scratch();
    await runAsChild(`git init -q '${starter}' && git init -q '${own}'`);
    const starterGitDir = join(starter, ".git");
    const inherited: Record<string, string> = {
      GIT_CONFIG_PARAMETERS: "'core.abbrev=12'",
      GIT_CONFIG_COUNT: "0",
    };
    for (const name of listed) {
      inherited[name] ??=
        name === "GIT_WORK_TREE" ? starter : join(starterGitDir, name.toLowerCase());
    }
    inherited.GIT_DIR = starterGitDir;
    const saved = Object.fromEntries(
      Object.keys(inherited).map((name) => [name, process.env[name]]),
    );
    Object.assign(process.env, inherited);
    try {
      const env = hostEnv();
      for (const name of listed.filter((name) => !CONFIG_SETTINGS.includes(name))) {
        expect(env[name], name).toBeUndefined();
      }
      expect(env.GIT_CONFIG_PARAMETERS).toBe(inherited.GIT_CONFIG_PARAMETERS);
      expect(env.GIT_CONFIG_COUNT).toBe("0");
      // A child's git answers for the folder it runs in, not the starter's.
      expect(await runAsChild(`git -C '${own}' rev-parse --absolute-git-dir`)).toBe(
        await realpath(join(own, ".git")),
      );
      const index = join(own, "scratch-index");
      expect(hostEnv({ GIT_INDEX_FILE: index }).GIT_INDEX_FILE).toBe(index);
    } finally {
      for (const [name, value] of Object.entries(saved)) {
        if (value === undefined) delete process.env[name];
        else process.env[name] = value;
      }
    }
  });
});

/**
 * Encephalon's conversion, A18 (docs/encephalon/4-conversion-and-interface.md;
 * the maintainer's ask: an Encephalon started from a shell the official
 * Infinitary gave its crewmate hands none of that task's channel on). Both
 * apps keep the same variable names and the same folder name for a task's
 * commands, so a child that inherited them ran `infinitary-*-axi` against
 * Infinitary's task.
 */
describe("hostEnv (no task's channel from whoever started the app)", () => {
  /** What a shell the official Infinitary gave a crewmate on a Mac carries, and the older names its commands still read. */
  const INHERITED: Readonly<Record<string, string>> = {
    INFINITARY_AXI_ADDRESS: "127.0.0.1:58280",
    INFINITARY_AXI_KEY:
      "/Users/sam/Library/Application Support/infinitary/task-channel/4be1c2a09d6f3e7a51.key",
    INFINITARY_AXI_VERSION: "0.8.19",
    INFINITARY_AXI_BASH: "C:\\Program Files\\Git\\bin\\bash.exe",
    FM3000_AXI_ADDRESS: "127.0.0.1:58280",
    FM3000_AXI_KEY:
      "/Users/sam/Library/Application Support/infinitary/task-channel/4be1c2a09d6f3e7a51.key",
    FM3000_AXI_VERSION: "0.8.19",
    INFINITARY_LOAD_HOLD: "ca5b9ada-aff3-452b-a4ce-a7cd92324237",
  };
  const NAMES = Object.keys(INHERITED);
  /** Where the official Infinitary keeps its task commands on a Mac: first on the path of every shell it gives a crewmate. */
  const THEIR_COMMANDS = "/Applications/Infinitary.app/Contents/Resources/axi-bin";
  const OWN_COMMANDS = "/Applications/Encephalon.app/Contents/Resources/axi-bin";
  /** What this app's own channel grants a task's shell, with and without the load line. */
  const OWN_GRANT = {
    env: {
      INFINITARY_AXI_ADDRESS: "127.0.0.1:61402",
      INFINITARY_AXI_KEY:
        "/Users/sam/Library/Application Support/encephalon/task-channel/9a03f7d1c25b8e4f60.key",
      INFINITARY_AXI_VERSION: "0.8.19",
    },
    path: [OWN_COMMANDS],
  };
  const OWN_GRANT_WITH_LOAD = {
    env: { ...OWN_GRANT.env, INFINITARY_LOAD_HOLD: "" },
    path: [OWN_COMMANDS],
  };

  const saved = {
    PATH: process.env.PATH,
    SHELL: process.env.SHELL,
    names: NAMES.map((name) => process.env[name]),
  };

  beforeEach(() => {
    resetLoginPathForTests();
    process.env.PATH = SYSTEM_PATH;
    for (const name of NAMES) delete process.env[name];
  });

  afterEach(() => {
    resetLoginPathForTests();
    process.env.PATH = saved.PATH;
    process.env.SHELL = saved.SHELL;
    NAMES.forEach((name, i) => {
      if (saved.names[i] === undefined) delete process.env[name];
      else process.env[name] = saved.names[i];
    });
  });

  it("hands a child none of the other task's variables and no folder of its commands, and a task's shell this app's own", () => {
    Object.assign(process.env, INHERITED);
    process.env.PATH = `${THEIR_COMMANDS}:${SYSTEM_PATH}`;

    const child = hostEnv();
    expect(NAMES.filter((name) => name in child)).toEqual([]);
    expect(child.PATH?.split(":")).not.toContain(THEIR_COMMANDS);
    expect(child.PATH?.split(":")).toEqual(expect.arrayContaining(SYSTEM_PATH.split(":")));
    expect(child.HOME).toBe(process.env.HOME);

    const shell = withTaskShell(hostEnv(), OWN_GRANT_WITH_LOAD);
    expect(
      Object.fromEntries(NAMES.filter((name) => name in shell).map((n) => [n, shell[n]])),
    ).toEqual(OWN_GRANT_WITH_LOAD.env);
    expect(shell.PATH?.split(":")[0]).toBe(OWN_COMMANDS);
    expect(shell.PATH?.split(":")).not.toContain(THEIR_COMMANDS);

    // A caller that names one keeps it: the load line's own tests wrap a program this way.
    expect(hostEnv({ INFINITARY_LOAD_HOLD: "an-outer-hold" }).INFINITARY_LOAD_HOLD).toBe(
      "an-outer-hold",
    );
  });

  it("starts a child that finds no task command of the app that started this one, and reads no key of its task", async () => {
    const dir = scratch();
    const theirs = join(dir, "Infinitary.app", "Contents", "Resources", "axi-bin");
    const own = join(dir, "Encephalon.app", "Contents", "Resources", "axi-bin");
    plantProgram(theirs, "infinitary-task-axi", "reached the other app");
    plantProgram(own, "infinitary-task-axi", "reached this app");
    // The shell asked at boot inherits the folder too, and hands it back in its answer.
    process.env.SHELL = writeLoginShellStub(join(dir, "shell"), {}).shell;
    Object.assign(process.env, INHERITED);
    process.env.PATH = `${theirs}:${SYSTEM_PATH}`;
    expect((await captureLoginPath()).entries).toContain(theirs);

    const asks =
      'infinitary-task-axi 2>/dev/null || echo "no task command"; echo "key:$INFINITARY_AXI_KEY"';
    expect(await runAsChild(asks)).toBe("no task command\nkey:");

    const granted = { env: OWN_GRANT.env, path: [own] };
    const inShell = await new Promise<string>((resolve, reject) => {
      execFile("/bin/sh", ["-c", asks], { env: withTaskShell(hostEnv(), granted) }, (error, out) =>
        error ? reject(error) : resolve(String(out).trim()),
      );
    });
    expect(inShell).toBe(`reached this app\nkey:${OWN_GRANT.env.INFINITARY_AXI_KEY}`);
  });

  /**
   * The rule, checked on every case up to a bound: what a child gets is what it
   * would get had the app been started with no task's channel at all. Each
   * case's expected environment is the one built from the same boot answer
   * and grant with nothing inherited, never worked out from the names.
   */
  it("gives every child the environment it would have with nothing inherited, for every set of the eight names and every place of the folder", async () => {
    const dir = scratch();
    const system = SYSTEM_PATH.split(":");
    /** How the search path was answered at boot, with the other app's folder in that answer or not. */
    type Boot = (folder: string | null) => Promise<void>;
    const noShellAnswered: Boot = async () => resetLoginPathForTests();
    const thePersonsShell: Boot = async (folder) => {
      resetLoginPathForTests();
      const startup = `PATH=${folder ? `'${folder}':` : ""}'/Users/sam/.nvm/versions/node/v24.11.0/bin':"$PATH"`;
      process.env.SHELL = writeLoginShellStub(join(dir, "shell"), {
        interactive: startup,
      }).shell;
      await captureLoginPath();
    };
    const aSettingsFile: Boot = async (folder) => {
      resetLoginPathForTests();
      configureSettingsPath(["/opt/tools/bin", ...(folder ? [folder] : []), "/usr/bin", "/bin"]);
    };
    const boots: [Boot, string | null][] = [
      [noShellAnswered, null],
      [thePersonsShell, null],
      [thePersonsShell, THEIR_COMMANDS],
      [aSettingsFile, null],
      [aSettingsFile, THEIR_COMMANDS],
    ];
    /** The other app's folder on the process path: nowhere, first as its shell puts it, between, and last. */
    const places = [
      system,
      [THEIR_COMMANDS, ...system],
      [...system.slice(0, 1), THEIR_COMMANDS, ...system.slice(1)],
      [...system, THEIR_COMMANDS],
    ];
    const grants = [undefined, OWN_GRANT, OWN_GRANT_WITH_LOAD];
    const built = () => grants.map((grant) => withTaskShell(hostEnv(), grant));
    const startedClean = () => {
      process.env.PATH = SYSTEM_PATH;
      for (const name of NAMES) delete process.env[name];
    };

    let cases = 0;
    for (const [boot, folder] of boots) {
      startedClean();
      await boot(null);
      const expected = built();
      startedClean();
      await boot(folder);
      for (const place of places) {
        process.env.PATH = place.join(":");
        for (let set = 0; set < 2 ** NAMES.length; set += 1) {
          NAMES.forEach((name, bit) => {
            if (set & (1 << bit)) process.env[name] = INHERITED[name];
            else delete process.env[name];
          });
          const got = built();
          // Comparing as text first keeps 15,360 cases quick; a difference is then shown whole.
          if (JSON.stringify(got) !== JSON.stringify(expected)) expect(got).toEqual(expected);
          cases += got.length;
        }
      }
    }
    // 5 boot answers, 4 places of the folder, 256 sets of the names, 3 grants.
    expect(cases).toBe(5 * 4 * 256 * 3);
  });
});
