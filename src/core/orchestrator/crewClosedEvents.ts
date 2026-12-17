import * as m from "@shared/i18n/messages.generated";
import { taskKindSchema } from "@shared/tasks";
import type { AppDatabase } from "../storage/db";
import type { EventLook } from "./scheduler";

export class CrewClosedEvents {
  constructor(private readonly db: AppDatabase) {}

  checkFilter(filter?: Record<string, string>): string | undefined {
    const project = filter?.project?.trim();
    // i18n-exempt: SQL, never shown to a person
    const projectExists = this.db.prepare("SELECT 1 FROM projects WHERE key = ?");
    if (project && !projectExists.get(project.toUpperCase()))
      return m.encephalonCrewClosedUnknownProject({ project });
    const kinds = filter?.kind?.trim();
    if (kinds && kinds.split(",").some((kind) => !taskKindSchema.safeParse(kind.trim()).success))
      return m.encephalonCrewClosedInvalidKinds({ kinds: taskKindSchema.options.join(", ") });
    return undefined;
  }

  look(cursor: string | null, filter?: Record<string, string>): EventLook {
    // i18n-exempt: SQL, never shown to a person
    const sequence = this.db.prepare("SELECT seq FROM sqlite_sequence WHERE name = 'task_events'");
    const end = (sequence.get() as { seq: number } | undefined)?.seq ?? 0;
    if (cursor === null) return { cursor: String(end), items: [] };
    const start = Number(cursor);
    if (!Number.isSafeInteger(start) || start < 0 || start > end)
      return { cursor: String(end), items: [], resynced: true };
    const project = filter?.project?.trim().toUpperCase();
    const kinds = filter?.kind?.trim() ? filter.kind.split(",").map((kind) => kind.trim()) : [];
    // i18n-exempt: SQL, never shown to a person
    const query = `SELECT e.task_id AS id,
      json_extract(e.data_json, '$.crewClose.key') AS key,
      json_extract(e.data_json, '$.crewClose.title') AS title,
      json_extract(e.data_json, '$.crewClose.kind') AS kind,
      json_extract(e.data_json, '$.crewClose.project') AS project,
      json_extract(e.data_json, '$.reason') AS reason
      FROM task_events e
      WHERE e.id > ? AND e.id <= ? AND json_valid(e.data_json)
        AND json_extract(e.data_json, '$.status') IN ('done', 'dropped')
        AND ((e.kind = 'landed' AND json_extract(e.data_json, '$.reason') = 'landed')
          OR (e.kind = 'merged' AND json_extract(e.data_json, '$.reason') = 'merged')
          OR (e.kind = 'failed' AND json_extract(e.data_json, '$.reason') = 'failed')
          OR (e.kind = 'status' AND json_extract(e.data_json, '$.reason') IN ('released', 'answered', 'settled', 'finished', 'cancelled', 'discarded', 'superseded')))
        AND json_extract(e.data_json, '$.crewClose.session') = 1
      ORDER BY e.id`;
    const rows = this.db.prepare(query).all(start, end) as {
      id: string;
      key: string;
      title: string;
      kind: string;
      project: string;
      reason: string;
    }[];
    const seen = new Set<string>();
    return {
      cursor: String(end),
      items: rows
        .filter((row) => {
          if (
            (project && row.project !== project) ||
            (kinds.length && !kinds.includes(row.kind)) ||
            seen.has(row.id)
          )
            return false;
          seen.add(row.id);
          return true;
        })
        .map((row) => ({
          id: `crew-closed:${row.id}`,
          // i18n-exempt: event evidence is served to the first mate
          summary: `${row.key || row.id} ${row.title} closed: ${row.reason}`,
        })),
    };
  }
}
