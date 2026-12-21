import { realpathSync, statSync } from "node:fs";
import { resolve } from "node:path";

/**
 * Whether two paths name one folder or file, however each was typed: another
 * letter case on a Mac or a Windows PC, an 8.3 short name such as RUNNER~1 on
 * Windows, or a link. Two places that both exist are one place when they have
 * the same device and file number, which every spelling of a path reaches
 * alike. A file system that gives no usable file number (0, or ReFS's all ones), or a place missing on
 * either side, falls back to each path's own name from the system (`realPath`).
 */
export function samePlace(a: string, b: string): boolean {
  try {
    return sameFile(statSync(a, { bigint: true }), statSync(b, { bigint: true }), a, b);
  } catch {
    return realPath(a) === realPath(b);
  }
}

const NO_NUMBER: ReadonlySet<bigint> = new Set([0n, 0xffffffffffffffffn]);

type Reading = { dev: bigint; ino: bigint };

function sameFile(one: Reading, other: Reading, a: string, b: string): boolean {
  // A volume that keeps no file numbers reads 0 for every file, and ReFS (a Windows Dev Drive) reads
  // all ones for each file whose 128-bit ID does not fit 64 bits (MS-FSCC), which would make any two
  // such files one place.
  if (NO_NUMBER.has(one.ino) || NO_NUMBER.has(other.ino)) return realPath(a) === realPath(b);
  return one.dev === other.dev && one.ino === other.ino;
}

/**
 * A path as the system names it, links followed, each part under the name the
 * disk keeps: a folder typed in other letter case, or on Windows by an 8.3
 * short name, reads as the name git gives a checkout's top. Node's own
 * `realpathSync` keeps those parts as typed; it still answers where the
 * system's call fails, as on a musl Linux without /proc. The path as given,
 * made absolute, when nothing is there.
 */
export function realPath(path: string): string {
  try {
    return realpathSync.native(path);
  } catch {
    try {
      return realpathSync(path);
    } catch {
      return resolve(path);
    }
  }
}
