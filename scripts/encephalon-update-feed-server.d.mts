import type { Server } from "node:http";

export const DEFAULT_PORT: number;
export const DEFAULT_ROOT: string;
export function parseRange(
  header: string | undefined,
  size: number,
): { start: number; end: number } | "unsatisfiable" | null;
export function createFeedServer(root: string): Server;
