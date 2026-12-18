// Encephalon's update feed file server (docs/encephalon/3-infrastructure.md, "Update feed").
//
// It serves one folder, read only, and holds no secrets. Installed copies read
// /feeds/<file> and /releases/v<version>/<file> under the address in
// packaging/release-source.json; `tailscale serve` puts HTTPS in front of this
// plain-HTTP listener, which only ever binds the loopback address.
//
// The file has no imports from the checkout, so the LaunchAgent can run a copy
// of it that stays in place when a worktree goes away.

import { createReadStream, realpathSync } from "node:fs";
import { readdir, stat } from "node:fs/promises";
import { createServer } from "node:http";
import { homedir } from "node:os";
import { extname, join, sep } from "node:path";
import { fileURLToPath } from "node:url";

export const DEFAULT_PORT = 47831;
export const DEFAULT_ROOT = join(homedir(), ".encephalon", "update-feed");

const NO_STORE = "no-store";
// A version's files never change once placed, so a cache may keep them for good.
const IMMUTABLE = "public, max-age=31536000, immutable";
const VERSION_FOLDER = /^v\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/;

const TYPES = {
  ".json": "application/json",
  ".yml": "text/yaml; charset=utf-8",
  ".yaml": "text/yaml; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
  ".sha256": "text/plain; charset=utf-8",
  ".zip": "application/zip",
  ".dmg": "application/x-apple-diskimage",
  ".exe": "application/vnd.microsoft.portable-executable",
};

const escapeHtml = (text) =>
  text.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

/** Parse a one-range `Range` header. `null` means serve the whole file; "unsatisfiable" means 416. */
export function parseRange(header, size) {
  const match = /^bytes=(\d*)-(\d*)$/.exec(header ?? "");
  if (!match) return null;
  const [, from, to] = match;
  if (from === "" && to === "") return null;
  let start;
  let end;
  if (from === "") {
    const suffix = Number(to);
    if (suffix === 0) return "unsatisfiable";
    start = Math.max(0, size - suffix);
    end = size - 1;
  } else {
    start = Number(from);
    end = to === "" ? size - 1 : Math.min(Number(to), size - 1);
  }
  if (start >= size || start > end) return "unsatisfiable";
  return { start, end };
}

function reply(response, status, headers, body) {
  response.writeHead(status, { "X-Content-Type-Options": "nosniff", ...headers });
  response.end(body);
}

async function indexPage(releasesDir) {
  let versions = [];
  try {
    versions = (await readdir(releasesDir, { withFileTypes: true }))
      .filter((entry) => entry.isDirectory() && VERSION_FOLDER.test(entry.name))
      .map((entry) => entry.name);
  } catch {}
  const key = (name) => name.slice(1).split(/[-.]/).slice(0, 3).map(Number);
  versions.sort((a, b) => {
    const [x, y] = [key(a), key(b)];
    for (let i = 0; i < 3; i += 1) if (x[i] !== y[i]) return y[i] - x[i];
    return 0;
  });
  const sections = [];
  for (const version of versions) {
    const files = (await readdir(join(releasesDir, version), { withFileTypes: true }))
      .filter((entry) => entry.isFile() && !entry.name.startsWith("."))
      .map((entry) => entry.name)
      .sort();
    const items = [];
    for (const name of files) {
      const { size } = await stat(join(releasesDir, version, name));
      const mebibytes = (size / 1048576).toFixed(1);
      items.push(
        `<li><a href="${encodeURIComponent(version)}/${encodeURIComponent(name)}">${escapeHtml(name)}</a> (${mebibytes} MiB)</li>`,
      );
    }
    sections.push(`<h2>${escapeHtml(version)}</h2><ul>${items.join("")}</ul>`);
  }
  const body = sections.length ? sections.join("") : "<p>No versions yet.</p>";
  return `<!doctype html><html lang="en"><meta charset="utf-8"><title>Encephalon releases</title><body><h1>Encephalon releases</h1>${body}</body></html>`;
}

/** Build the feed server for a folder. It does not listen until the caller says so. */
export function createFeedServer(root) {
  const base = realpathSync(root);
  return createServer(async (request, response) => {
    try {
      if (request.method !== "GET" && request.method !== "HEAD") {
        reply(response, 405, { Allow: "GET, HEAD", "Cache-Control": NO_STORE }, "");
        return;
      }
      let path;
      try {
        path = decodeURIComponent(new URL(request.url, "http://feed.invalid").pathname);
      } catch {
        reply(response, 400, { "Cache-Control": NO_STORE }, "");
        return;
      }
      const head = request.method === "HEAD";
      if (path === "/releases/" || path === "/releases") {
        const page = await indexPage(join(base, "releases"));
        reply(
          response,
          200,
          {
            "Content-Type": "text/html; charset=utf-8",
            "Content-Length": Buffer.byteLength(page),
            "Cache-Control": NO_STORE,
          },
          head ? undefined : page,
        );
        return;
      }
      const parts = path.split("/").slice(1);
      const area = parts[0];
      const segments = parts.slice(1);
      const named =
        (area === "feeds" || area === "releases") &&
        segments.length > 0 &&
        segments.every((s) => s !== "" && s !== "." && s !== ".." && !s.startsWith(".") && !s.includes("\\"));
      if (!named) {
        reply(response, 404, { "Cache-Control": NO_STORE }, "");
        return;
      }
      let file;
      try {
        // realpath follows links, so a link inside the folder cannot lead a request out of it.
        file = realpathSync(join(base, area, ...segments));
      } catch {
        reply(response, 404, { "Cache-Control": NO_STORE }, "");
        return;
      }
      const info = await stat(file);
      if (!file.startsWith(base + sep) || !info.isFile()) {
        reply(response, 404, { "Cache-Control": NO_STORE }, "");
        return;
      }
      const cache = area === "feeds" ? NO_STORE : IMMUTABLE;
      const common = {
        "Content-Type": TYPES[extname(file).toLowerCase()] ?? "application/octet-stream",
        "Accept-Ranges": "bytes",
        "Cache-Control": cache,
      };
      const range = parseRange(request.headers.range, info.size);
      if (range === "unsatisfiable") {
        reply(response, 416, { ...common, "Content-Range": `bytes */${info.size}` }, "");
        return;
      }
      const [status, start, end, extra] = range
        ? [206, range.start, range.end, { "Content-Range": `bytes ${range.start}-${range.end}/${info.size}` }]
        : [200, 0, info.size - 1, {}];
      response.writeHead(status, {
        ...common,
        ...extra,
        "Content-Length": info.size === 0 ? 0 : end - start + 1,
        "X-Content-Type-Options": "nosniff",
      });
      if (head || info.size === 0) {
        response.end();
        return;
      }
      const stream = createReadStream(file, { start, end });
      stream.on("error", () => response.destroy());
      response.on("close", () => stream.destroy());
      stream.pipe(response);
    } catch {
      if (response.headersSent) response.destroy();
      else reply(response, 500, { "Cache-Control": NO_STORE }, "");
    }
  });
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const root = process.env.ENCEPHALON_UPDATE_FEED_ROOT ?? DEFAULT_ROOT;
  const port = Number(process.env.ENCEPHALON_UPDATE_FEED_PORT ?? DEFAULT_PORT);
  createFeedServer(root).listen(port, "127.0.0.1", () => {
    console.log(`Serving ${root} on 127.0.0.1:${port}`);
  });
}
