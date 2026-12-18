export const FIRST_VERSION: string;
export const KEEP_VERSIONS: number;
export function compareVersions(a: string, b: string): number;
export function nextVersion(tags: string[]): string;
export function sha256File(path: string): Promise<string>;
export function sidecarText(sha256: string, name: string): string;
export function readBackDigest(url: string): Promise<string>;
export type FeedIo = {
  place(source: string, version: string, name: string): Promise<void>;
  writeSidecar(version: string, name: string, text: string): Promise<void>;
  stageFeed(name: string, text: string): Promise<void>;
  commitFeed(name: string): Promise<void>;
  versions(): Promise<string[]>;
  removeVersion(version: string): Promise<void>;
};
export function folderIo(root: string): FeedIo;
export function publishVersion(options: {
  version: string;
  files: { path: string; name: string }[];
  feedFiles: Record<string, string>;
  baseUrl: string;
  io: FeedIo;
  readBack?: (url: string) => Promise<string>;
  digest?: (path: string) => Promise<string>;
  keep?: number;
  log?: (line: string) => void;
}): Promise<{ placed: string[]; switched: string[] }>;
