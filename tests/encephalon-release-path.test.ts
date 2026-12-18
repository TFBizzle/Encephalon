import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { encode } from "@toon-format/toon";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  type FeedIo,
  folderIo,
  nextVersion,
  publishVersion,
  readBackDigest,
  sha256File,
  sidecarText,
} from "../scripts/encephalon-feed-publish.mjs";
import {
  checkNumbering,
  checkSums,
  parseReceipt,
  parseTags,
  receiptOutcome,
  signWithKey,
} from "../scripts/encephalon-release.mjs";
import { createFeedServer } from "../scripts/encephalon-update-feed-server.mjs";

/**
 * Intent: the captain's plan for Encephalon's own release path (ENCE-336, the
 * feed-release part). It numbers the next patch above the newest encephalon-v
 * tag, never below 0.1.31; it checks each download against its SHA256SUMS; and
 * it changes the feed files only after every placed file and its .sha256
 * sidecar read back through the feed's address with the digest they were
 * placed with. It keeps the newest 6 versions.
 */

const sha256 = (text: string) => createHash("sha256").update(text).digest("hex");

describe("the next version", () => {
  it.each([
    [[], "0.1.31"],
    [["refs/tags/encephalon-v0.1.31"], "0.1.32"],
    [["encephalon-v0.1.40", "encephalon-v0.1.9"], "0.1.41"],
    [["encephalon-v0.1.5"], "0.1.31"],
    [["refs/tags/encephalon-v0.2.0"], "0.2.1"],
    [
      [
        "refs/tags/v0.8.16",
        "refs/tags/encephalon-alpha-v0.9.0-alpha.1",
        "refs/tags/encephalon-v0.1.31-rc.1",
      ],
      "0.1.31",
    ],
  ])("after the tags %j is %s", (tags, expected) => {
    expect(nextVersion(tags)).toBe(expected);
  });
});

/**
 * Intent: the captain approves the signing key each time (ENCE-336's plan), and
 * the Mac step waits for that approval, then stops on approval, denial or
 * expiry. The stand-in below plays the `infinitary-secrets-axi` command: it
 * prints receipts as the app's own encoder does and answers each request's
 * states in order, the way the app's receipts move.
 */
describe("the wait for the signing key's approval", () => {
  function standIn(requests: Record<string, [string, number?][]>, issued = 0) {
    const calls: string[][] = [];
    const left = new Map(Object.entries(requests).map(([id, states]) => [id, [...states]]));
    let next = issued;
    const ids = Object.keys(requests);
    const secrets = (args: string[]) => {
      calls.push(args);
      const print = (request: string, [state, exitCode]: [string, number?]) =>
        encode({ receipt: { request, state, ...(exitCode === undefined ? {} : { exitCode }) } });
      if (args[0] === "inject") {
        const request = ids[next++] as string;
        return print(request, ["waiting"]);
      }
      const queue = left.get(args[1] as string);
      if (!queue) return encode({ unknown: args[1] });
      const state =
        queue.length > 1 ? (queue.shift() as [string, number?]) : (queue[0] as [string, number?]);
      return print(args[1] as string, state);
    };
    return { secrets, calls };
  }

  const options = (
    secrets: (args: string[]) => string,
    earlier?: { attempt: number; request?: string },
  ) => {
    const saved: { attempt: number; request?: string }[] = [];
    return {
      saved,
      options: {
        secrets,
        earlier,
        save: (sign: { attempt: number; request?: string }) => saved.push(sign),
        intent: (attempt: number) => `release-0.1.32-${attempt}`,
        reason: "Sign Encephalon 0.1.32",
        program: ["node", "release.mjs"],
        again: "release --version 0.1.32 --go",
        pause: async () => {},
        log: () => {},
      },
    };
  };
  const injects = (calls: string[][]) => calls.filter((args) => args[0] === "inject");

  it("waits through waiting and executing and succeeds on completed with exit 0", async () => {
    const f = standIn({ r1: [["waiting"], ["waiting"], ["executing"], ["completed", 0]] });
    const run = options(f.secrets);
    await signWithKey(run.options);
    expect(injects(f.calls)).toHaveLength(1);
    expect(f.calls.filter((args) => args[0] === "status").length).toBeGreaterThan(3);
    expect(run.saved.at(-1)).toEqual({ attempt: 1, request: "r1" });
  });

  it.each([
    ["denied", [["waiting"], ["denied"]], /ended denied/],
    ["expired", [["waiting"], ["expired"]], /ended expired/],
    ["cancelled", [["cancelled"]], /ended cancelled/],
    ["finished with a failure", [["executing"], ["completed", 1]], /exit 1/],
  ] as const)("stops when the use is %s", async (_name, states, message) => {
    const f = standIn({ r1: states.map((state) => [...state]) as [string, number?][] });
    await expect(signWithKey(options(f.secrets).options)).rejects.toThrow(message);
  });

  it("asks under a new intent after an earlier use ended without success", async () => {
    const f = standIn({ r1: [["denied"]], r2: [["completed", 0]] }, 1);
    const run = options(f.secrets, { attempt: 1, request: "r1" });
    await signWithKey(run.options);
    const first = injects(f.calls)[0] ?? [];
    const id = first[first.indexOf("--id") + 1];
    expect(id).toBe("release-0.1.32-2");
    expect(run.saved.at(-1)).toEqual({ attempt: 2, request: "r2" });
  });

  it("goes on waiting for a use still waiting, without asking again", async () => {
    const f = standIn({ r1: [["waiting"], ["executing"], ["completed", 0]] });
    await signWithKey(options(f.secrets, { attempt: 1, request: "r1" }).options);
    expect(injects(f.calls)).toHaveLength(0);
  });

  it("asks again when the use finished but the app it made did not verify", async () => {
    const f = standIn({ r1: [["completed", 0]], r2: [["completed", 0]] }, 1);
    await signWithKey(options(f.secrets, { attempt: 1, request: "r1" }).options);
    expect(injects(f.calls)).toHaveLength(1);
  });

  it("never asks again when it cannot tell how the earlier request ended", async () => {
    const f = standIn({ r1: [["unknown"]] });
    await expect(
      signWithKey(options(f.secrets, { attempt: 1, request: "r1" }).options),
    ).rejects.toThrow(/cannot tell/);
    expect(injects(f.calls)).toHaveLength(0);
  });
});

describe("the tag a release is built from", () => {
  const sha = (digit: string) => digit.repeat(40);
  const listing = [
    `${sha("a")}\trefs/tags/encephalon-v0.1.31`,
    `${sha("b")}\trefs/tags/encephalon-v0.1.32`,
    `${sha("c")}\trefs/tags/encephalon-v0.1.33`,
    `${sha("d")}\trefs/tags/encephalon-v0.1.33^{}`,
  ].join("\n");

  it("reads a tag's commit, an annotated tag's by its peeled line", () => {
    expect(parseTags(listing).get("encephalon-v0.1.33")).toBe(sha("d"));
    expect(parseTags(listing).get("encephalon-v0.1.31")).toBe(sha("a"));
  });

  it("accepts the next version above the other tags when its tag is on the commit", () => {
    expect(() => checkNumbering(parseTags(listing), "0.1.33", sha("d"))).not.toThrow();
  });

  it("refuses a version typed other than the next, whatever its tag", () => {
    const tags = parseTags(`${listing}\n${sha("e")}\trefs/tags/encephalon-v0.1.40`);
    expect(() => checkNumbering(tags, "0.1.40", sha("e"))).toThrow(/next version is 0\.1\.34/);
  });

  it("refuses a tag that is missing or on another commit", () => {
    expect(() => checkNumbering(parseTags(listing), "0.1.34", sha("f"))).toThrow(/not tagged/);
    expect(() => checkNumbering(parseTags(listing), "0.1.33", sha("f"))).toThrow(/not /);
  });
});

describe("a download's SHA256SUMS", () => {
  let folder: string;
  beforeEach(() => {
    folder = mkdtempSync(join(tmpdir(), "encephalon-sums-"));
    writeFileSync(join(folder, "a.zip"), "alpha");
    mkdirSync(join(folder, "aur"));
    writeFileSync(join(folder, "aur", "PKGBUILD"), "recipe");
  });
  afterEach(() => rmSync(folder, { recursive: true, force: true }));

  it("passes when every listed file, in a folder too, has its digest", async () => {
    const sums = `${sha256("alpha")}  a.zip\n${sha256("recipe")}  aur/PKGBUILD\n`;
    expect(await checkSums(folder, sums, ["a.zip"])).toEqual(["a.zip", "aur/PKGBUILD"]);
  });

  it("refuses a file whose bytes differ from the digest listed", async () => {
    await expect(checkSums(folder, `${sha256("other")}  a.zip\n`)).rejects.toThrow(/a\.zip is/);
  });

  it("refuses a list that leaves out a file the release needs", async () => {
    await expect(checkSums(folder, `${sha256("alpha")}  a.zip\n`, ["b.exe"])).rejects.toThrow(
      /does not list b\.exe/,
    );
  });
});

/**
 * The signing wait reads a Secrets receipt (src/core/secrets/requests.ts,
 * UseReceipt) as `infinitary-secrets-axi` prints it, which is the app's own
 * TOON encoding of the channel's answer (src/core/axi/channel.ts).
 */
describe("the receipt of a signing request", () => {
  const printed = (receipt: object) => encode({ receipt, help: "Approval is separate." });

  it("reads the request, state and exit of a receipt as the command prints it", () => {
    expect(parseReceipt(printed({ request: "r-7", state: "waiting" }))).toEqual({
      request: "r-7",
      state: "waiting",
    });
    expect(parseReceipt(printed({ request: "r-7", state: "completed", exitCode: 0 }))).toEqual({
      request: "r-7",
      state: "completed",
      exitCode: 0,
    });
  });

  it("finds no receipt in the answer for an id the task never used", () => {
    expect(parseReceipt(encode({ unknown: "r-7", help: "This task made no use." }))).toBeNull();
  });

  it("waits while a use waits or runs, is done only on exit 0, and fails on every other end", () => {
    const outcome = (state: string, exitCode?: number) =>
      receiptOutcome(
        parseReceipt(
          printed({ request: "r", state, ...(exitCode === undefined ? {} : { exitCode }) }),
        ),
      );
    expect(outcome("waiting")).toBe("wait");
    expect(outcome("executing")).toBe("wait");
    expect(outcome("completed", 0)).toBe("done");
    expect(outcome("completed", 1)).toBe("failed");
    for (const ended of [
      "denied",
      "cancelled",
      "expired",
      "invalidated",
      "unavailable",
      "unknown",
    ]) {
      expect(outcome(ended), ended).toBe("failed");
    }
    expect(receiptOutcome(null)).toBe("failed");
  });
});

/**
 * The publish order, as a rule: no feed file changes before every placed file
 * and sidecar has read back with the digest it was placed with. Every
 * failure point of every call, for 1 to 4 files, is run on the real
 * publishVersion; the folder is in memory so that each call is recorded.
 */
describe("the order a version reaches the feed", () => {
  type Call = { op: string; name?: string };

  function memory(files: string[], failAt: number | null, kind: "throw" | "wrong") {
    const log: Call[] = [];
    const sidecars = new Map<string, string>();
    let count = 0;
    const tick = (op: string, name?: string) => {
      log.push({ op, name });
      const at = count;
      count += 1;
      if (at === failAt && kind === "throw") throw new Error(`${op} failed`);
      return at === failAt;
    };
    const io: FeedIo = {
      place: async (_source, _version, name) => void tick("place", name),
      writeSidecar: async (_version, name, text) => {
        tick("sidecar", name);
        sidecars.set(name, text);
      },
      stageFeed: async (name) => void tick("stage", name),
      commitFeed: async (name) => void tick("commit", name),
      versions: async () => ["0.1.31"],
      removeVersion: async () => {},
    };
    const readBack = async (url: string) => {
      const name = basename(url);
      const wrong = tick("read", name);
      if (wrong) return "0".repeat(64);
      return name.endsWith(".sha256")
        ? sha256(sidecars.get(name.slice(0, -7)) ?? "")
        : sha256(`bytes of ${name}`);
    };
    const options = {
      version: "0.1.32",
      files: files.map((name) => ({ path: `/work/${name}`, name })),
      feedFiles: {
        "versions/0.1.32.json": "{}",
        "encephalon-builds.json": "{}",
        "latest-mac.yml": "mac",
      },
      baseUrl: "https://feed.example/",
      io,
      readBack,
      digest: async (path: string) => sha256(`bytes of ${basename(path)}`),
    };
    return { log, options };
  }

  const names = (count: number) => Array.from({ length: count }, (_, i) => `file-${i}.zip`);

  for (const count of [1, 2, 3, 4]) {
    it(`with ${count} file(s) changes no feed file before all ${count * 2} read-backs pass, whatever call fails`, async () => {
      const clean = memory(names(count), null, "throw");
      await publishVersion(clean.options);
      const reads = clean.log
        .map((call, index) => (call.op === "read" ? index : -1))
        .filter((index) => index >= 0);
      const commits = clean.log
        .map((call, index) => (call.op === "commit" ? index : -1))
        .filter((index) => index >= 0);
      expect(reads).toHaveLength(count * 2);
      expect(commits).toHaveLength(3);
      expect(Math.min(...commits)).toBeGreaterThan(Math.max(...reads));
      expect(clean.log.at(commits.at(-1) ?? 0)?.name).toBe("latest-mac.yml");
      const total = clean.log.length;
      for (let failAt = 0; failAt < total; failAt += 1) {
        for (const kind of ["throw", "wrong"] as const) {
          const faulted = memory(names(count), failAt, kind);
          const outcome = await publishVersion(faulted.options).then(
            () => "published",
            () => "refused",
          );
          const firstCommit = faulted.log.findIndex((call) => call.op === "commit");
          const readsBefore = faulted.log
            .slice(0, firstCommit === -1 ? undefined : firstCommit)
            .filter((call) => call.op === "read").length;
          const where = `${kind} at call ${failAt} (${clean.log[failAt]?.op})`;
          if (kind === "wrong" && clean.log[failAt]?.op !== "read") continue;
          const commitFault = clean.log[failAt]?.op === "commit";
          if (!commitFault) expect(outcome, where).toBe("refused");
          if (firstCommit !== -1) expect(readsBefore, where).toBe(count * 2);
          if (outcome === "refused" && !commitFault) expect(firstCommit, where).toBe(-1);
        }
      }
    });
  }
});

describe("a version published into a feed folder and read back over HTTP", () => {
  let scratch: string;
  let server: ReturnType<typeof createFeedServer>;
  let origin: string;
  let feed: string;

  beforeEach(async () => {
    scratch = mkdtempSync(join(tmpdir(), "encephalon-publish-"));
    feed = join(scratch, "feed");
    mkdirSync(join(feed, "feeds"), { recursive: true });
    for (const old of ["0.1.20", "0.1.21", "0.1.22", "0.1.23", "0.1.24", "0.1.25", "0.1.26"]) {
      mkdirSync(join(feed, "releases", `v${old}`), { recursive: true });
      writeFileSync(join(feed, "releases", `v${old}`, "x.zip"), old);
    }
    writeFileSync(join(feed, "feeds", "latest-mac.yml"), "version: 0.1.26\n");
    server = createFeedServer(feed);
    await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
    origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;
    writeFileSync(join(scratch, "Encephalon-0.1.27.zip"), "the new zip");
  });
  afterEach(() => {
    server.close();
    rmSync(scratch, { recursive: true, force: true });
  });

  it("places the file and its sidecar, then switches the feed, and keeps the newest 6 versions", async () => {
    const source = join(scratch, "Encephalon-0.1.27.zip");
    await publishVersion({
      version: "0.1.27",
      files: [{ path: source, name: "Encephalon-0.1.27.zip" }],
      feedFiles: { "latest-mac.yml": "version: 0.1.27\n", "versions/0.1.27.json": "{}" },
      baseUrl: origin,
      io: folderIo(feed),
    });
    const placed = join(feed, "releases", "v0.1.27");
    expect(await sha256File(join(placed, "Encephalon-0.1.27.zip"))).toBe(sha256("the new zip"));
    expect(readFileSync(join(placed, "Encephalon-0.1.27.zip.sha256"), "utf8")).toBe(
      sidecarText(sha256("the new zip"), "Encephalon-0.1.27.zip"),
    );
    expect(readFileSync(join(feed, "feeds", "latest-mac.yml"), "utf8")).toBe("version: 0.1.27\n");
    expect(existsSync(join(feed, "feeds", "versions", "0.1.27.json"))).toBe(true);
    expect(readdirSync(join(feed, "releases")).sort()).toEqual([
      "v0.1.22",
      "v0.1.23",
      "v0.1.24",
      "v0.1.25",
      "v0.1.26",
      "v0.1.27",
    ]);
  });

  it("leaves the feed as it was when the address serves other bytes than were placed", async () => {
    const source = join(scratch, "Encephalon-0.1.27.zip");
    await expect(
      publishVersion({
        version: "0.1.27",
        files: [{ path: source, name: "Encephalon-0.1.27.zip" }],
        feedFiles: { "latest-mac.yml": "version: 0.1.27\n" },
        baseUrl: origin,
        io: folderIo(feed),
        readBack: async (url) =>
          url.endsWith(".zip") ? sha256("not the zip") : readBackDigest(url),
      }),
    ).rejects.toThrow(/reads back as/);
    expect(readFileSync(join(feed, "feeds", "latest-mac.yml"), "utf8")).toBe("version: 0.1.26\n");
    expect(readdirSync(join(feed, "releases"))).toContain("v0.1.20");
  });
});
