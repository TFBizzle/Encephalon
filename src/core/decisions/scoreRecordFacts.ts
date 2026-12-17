import type { TaskTime } from "@shared/taskTime";
import type { TaskRecord } from "../storage/taskRecords";
import type { ReportEntry } from "../tasks/reportEntry";

export function finalLessons(reports: readonly Pick<ReportEntry, "text">[]): string | null {
  const report = reports.at(-1);
  return report?.text.match(/^(?:#{1,6}\s*)?Lessons\s*:\s*(.+)$/im)?.[1]?.trim() || null;
}

export function medianWorkingTime(
  task: TaskRecord,
  peers: readonly TaskRecord[],
  time: (task: TaskRecord) => TaskTime,
): number | null {
  const kind = task.shape?.kind;
  if (!kind) return null;
  const values = peers
    .filter(
      (peer) =>
        peer.id !== task.id &&
        peer.projectId === task.projectId &&
        peer.shape?.kind === kind &&
        (peer.status === "done" || peer.status === "dropped"),
    )
    .flatMap((peer) => {
      const lane = time(peer).lanes.find((item) => item.lane === "working");
      return lane?.spans.length ? [lane.totalMs] : [];
    })
    .sort((a, b) => a - b);
  const middle = Math.floor(values.length / 2);
  if (!values.length) return null;
  if (values.length % 2) return values[middle] ?? null;
  return ((values[middle - 1] ?? 0) + (values[middle] ?? 0)) / 2;
}
