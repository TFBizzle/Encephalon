import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
// @ts-expect-error the server is a plain script with no type file
import {
  createFeedServer,
  DEFAULT_PORT,
  parseRange,
} from "../scripts/encephalon-update-feed-server.mjs";

/**
 * Intent: the captain's plan for the update feed host (docs/encephalon/3-infrastructure.md,
 * "Update feed"): one folder served read only, GET and HEAD with byte ranges, no-store under
 * feeds/, immutable under releases/, and an index page at /releases/ listing each version's files.
 */

const installer = Buffer.from("0123456789abcdefghij");
let scratch: string;
let server: ReturnType<typeof createFeedServer>;
let origin: string;

beforeAll(async () => {
  scratch = mkdtempSync(join(tmpdir(), "encephalon-feed-"));
  const root = join(scratch, "feed");
  mkdirSync(join(root, "feeds"), { recursive: true });
  mkdirSync(join(root, "releases", "v0.1.31"), { recursive: true });
  mkdirSync(join(root, "releases", "v0.1.9"), { recursive: true });
  writeFileSync(join(root, "feeds", "current.json"), '{"version":"0.1.31"}');
  writeFileSync(join(root, "releases", "v0.1.31", "Encephalon-0.1.31.zip"), installer);
  writeFileSync(join(root, "releases", "v0.1.31", "Encephalon-0.1.31.zip.sha256"), "abc");
  writeFileSync(join(root, "releases", "v0.1.9", "Encephalon-0.1.9.zip"), "old");
  writeFileSync(join(scratch, "secret.txt"), "outside");
  symlinkSync(join(scratch, "secret.txt"), join(root, "feeds", "link.txt"));
  server = createFeedServer(root);
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(() => {
  server.close();
  rmSync(scratch, { recursive: true, force: true });
});

describe("the update feed file server", () => {
  it("serves a feed file uncached", async () => {
    const res = await fetch(`${origin}/feeds/current.json`);
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(await res.text()).toBe('{"version":"0.1.31"}');
  });

  it("serves a release file as immutable and answers HEAD with the size and no body", async () => {
    const url = `${origin}/releases/v0.1.31/Encephalon-0.1.31.zip`;
    const get = await fetch(url);
    expect(get.headers.get("cache-control")).toContain("immutable");
    expect(Buffer.from(await get.arrayBuffer())).toEqual(installer);
    const head = await fetch(url, { method: "HEAD" });
    expect(head.status).toBe(200);
    expect(head.headers.get("content-length")).toBe("20");
    expect(head.headers.get("accept-ranges")).toBe("bytes");
    expect(await head.text()).toBe("");
  });

  it("answers byte ranges so an interrupted download resumes", async () => {
    const url = `${origin}/releases/v0.1.31/Encephalon-0.1.31.zip`;
    const res = await fetch(url, { headers: { Range: "bytes=5-9" } });
    expect(res.status).toBe(206);
    expect(res.headers.get("content-range")).toBe("bytes 5-9/20");
    expect(await res.text()).toBe("56789");
    const tail = await fetch(url, { headers: { Range: "bytes=-4" } });
    expect(await tail.text()).toBe("ghij");
    const past = await fetch(url, { headers: { Range: "bytes=20-" } });
    expect(past.status).toBe(416);
    expect(past.headers.get("content-range")).toBe("bytes */20");
  });

  it("lists each version's files at /releases/, newest first", async () => {
    const res = await fetch(`${origin}/releases/`);
    const page = await res.text();
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(page).toContain('href="v0.1.31/Encephalon-0.1.31.zip"');
    expect(page).toContain('href="v0.1.31/Encephalon-0.1.31.zip.sha256"');
    expect(page.indexOf("v0.1.31")).toBeLessThan(page.indexOf("v0.1.9"));
  });

  it("refuses writes, paths out of the folder and anything outside feeds/ and releases/", async () => {
    expect((await fetch(`${origin}/feeds/current.json`, { method: "PUT", body: "x" })).status).toBe(
      405,
    );
    expect((await fetch(`${origin}/feeds/link.txt`)).status).toBe(404);
    expect((await fetch(`${origin}/feeds/%2e%2e/secret.txt`)).status).toBe(404);
    expect((await fetch(`${origin}/feeds/..%2fsecret.txt`)).status).toBe(404);
    expect((await fetch(`${origin}/`)).status).toBe(404);
    expect((await fetch(`${origin}/feeds/`)).status).toBe(404);
    expect((await fetch(`${origin}/releases/v0.1.31/missing.zip`)).status).toBe(404);
  });
});

describe("the range parser", () => {
  it("reads open, closed and suffix ranges and ignores forms it does not serve", () => {
    expect(parseRange("bytes=0-", 10)).toEqual({ start: 0, end: 9 });
    expect(parseRange("bytes=2-100", 10)).toEqual({ start: 2, end: 9 });
    expect(parseRange("bytes=-3", 10)).toEqual({ start: 7, end: 9 });
    expect(parseRange("bytes=0-1,4-5", 10)).toBeNull();
    expect(parseRange(undefined, 10)).toBeNull();
  });
});

describe("the feed's port", () => {
  it("is not one of the official app's ports", () => {
    expect([47623, 47723]).not.toContain(DEFAULT_PORT);
  });
});
