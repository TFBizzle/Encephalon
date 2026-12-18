import type { ReportEntry } from "../tasks/reportEntry";

export function finalLessons(reports: readonly Pick<ReportEntry, "text">[]): string | null {
  const report = reports.at(-1);
  return report?.text.match(/^(?:#{1,6}\s*)?Lessons\s*:\s*(.+)$/im)?.[1]?.trim() || null;
}

/** The middle of the finished peers' working times; null when there are none. */
export function medianOf(values: readonly number[]): number | null {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  if (!sorted.length) return null;
  if (sorted.length % 2) return sorted[middle] ?? null;
  return ((sorted[middle - 1] ?? 0) + (sorted[middle] ?? 0)) / 2;
}
