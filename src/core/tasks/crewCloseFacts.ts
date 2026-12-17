import type { TaskRecord } from "../storage/taskRecords";
import type { TaskService } from "./taskService";

/** Facts at the close stay stable if the task is moved or renamed before a rule looks. */
export function crewCloseFacts(tasks: TaskService, record: TaskRecord) {
  return {
    session: tasks.archive.recordedSessions(record.id).length > 0,
    project: tasks.projects.get(record.projectId)?.key ?? "",
    kind: record.kind,
    key: record.key,
    title: record.title,
  };
}
