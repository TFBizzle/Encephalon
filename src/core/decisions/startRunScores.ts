import type { QuestionTurnsOptions } from "../session/questionTurns";
import type { AppDatabase } from "../storage/db";
import { DecisionStore } from "../storage/decisionStore";
import { taskReadTable } from "../storage/taskRecordFields";
import type { TaskRecord } from "../storage/taskRecords";
import { TaskSessionStore } from "../storage/taskSessionStore";
import { closedIn } from "../tasks/taskCloses";
import type { TaskService } from "../tasks/taskService";
import type { DecisionModels } from "./decisionModel";
import type { RunScoreFacts } from "./scoreFacts";
import { scoreMaker } from "./scoreMaker";
import { scoreQuestion } from "./scoreQuestion";
import { finalLessons, medianOf } from "./scoreRecordFacts";

type Rubrics = {
  scoring: (
    project?: string,
  ) => { rubric: Parameters<typeof scoreQuestion>[0]["rubric"]; hash: string } | undefined;
};

/** The working times finished tasks of the same project and kind kept at their close. */
function peerWorkingTimes(db: AppDatabase, record: TaskRecord): number[] {
  const kind = record.shape?.kind;
  if (!kind) return [];
  try {
    return (
      db
        .prepare(
          // i18n-exempt: SQL, never shown to a person
          `SELECT w.total_ms AS ms FROM ${taskReadTable(db)} t JOIN task_time_totals w ON w.task_id = t.id AND w.lane = 'working'
           WHERE t.id <> ? AND t.project_id IS ? AND json_extract(t.shape_json, '$.kind') = ?
             AND t.status IN ('done', 'dropped')`,
        )
        .all(record.id, record.projectId ?? null, kind) as { ms: number }[]
    ).map((row) => row.ms);
  } catch {
    return [];
  }
}

function keptWorkingMs(db: AppDatabase, id: string): number | null {
  try {
    const row = db
      // i18n-exempt: SQL, never shown to a person
      .prepare("SELECT total_ms AS ms FROM task_time_totals WHERE task_id = ? AND lane = 'working'")
      .get(id) as { ms: number } | undefined;
    return row?.ms ?? null;
  } catch {
    return null;
  }
}

/** The record facts of one closed task, and nothing about its spending. */
export function runScoreFacts(
  db: AppDatabase,
  tasks: TaskService,
  record: TaskRecord,
): RunScoreFacts {
  const events = tasks.timeline(record.id);
  const sessions = new TaskSessionStore(db).list(record.id);
  const verdicts = events.flatMap((event) =>
    event.kind === "review" && typeof event.data?.reviewVerdict === "string"
      ? [event.data.reviewVerdict]
      : [],
  );
  // The reply check's receipt answers review only for a reply that corrects how the agents work.
  const corrections = db
    .prepare(
      // i18n-exempt: SQL, never shown to a person
      "SELECT COUNT(*) AS n FROM decisions WHERE kind = 'correction' AND verdict = 'review' AND task_id = ?",
    )
    .get(record.id) as { n: number };
  return {
    closeReason: record.closedReason ?? "closed",
    corrections: corrections.n,
    freshTries: Math.max(0, sessions.filter((session) => session.began === "start").length - 1),
    escalations: events.filter((event) => event.kind === "escalated").length,
    reviewVerdicts: verdicts.length ? verdicts.join(", ") : null,
    reviewRounds: verdicts.length,
    checkRepairRounds: record.delivery?.ciRepair?.repairs?.length ?? null,
    workingMs: keptWorkingMs(db, record.id),
    medianWorkingMs: medianOf(peerWorkingTimes(db, record)),
    lessons: finalLessons(tasks.reportEntries(record.id)),
  };
}

/**
 * Scores each crew task as it closes (docs/run-scores.md): one bounded
 * question per rubric part, asked of a model of another maker than the
 * builder's, and one `score` row in the decisions ledger. A task with no
 * crewmate session, a review task, a project with no rubric on, a builder or
 * scorer whose maker is not known and a refused or failed question all end
 * unscored, and nothing retries.
 */
export function startRunScores(options: {
  db: AppDatabase;
  tasks: TaskService;
  models: DecisionModels;
  runbooks: Rubrics;
  questionModels: () => QuestionTurnsOptions;
}) {
  const ledger = new DecisionStore(options.db);
  const stopController = new AbortController();
  const asked = new Map<string, Promise<void>>();
  // One close at a time: a batch of closes must not open a model session each at once.
  let line: Promise<unknown> = Promise.resolve();
  const score = (id: string): Promise<void> => {
    const running = asked.get(id);
    if (running) return running;
    const work = line.then(() => scoreOnce(id));
    line = work.catch(() => undefined);
    asked.set(id, work);
    return work;
  };
  const scoreOnce = async (id: string) => {
    const record = options.tasks.get(id);
    if (!record || record.shape?.kind === "review" || ledger.score(id)) return;
    if (!options.models.allowsUse("run-score")) return;
    const rubric = options.runbooks.scoring(record.projectId ?? undefined);
    if (!rubric) return;
    const sessions = new TaskSessionStore(options.db).list(id);
    if (sessions.length === 0) return;
    const routed = ledger.latestRouting(id);
    if (!routed?.provider || !routed.model) return;
    const models = options.questionModels();
    const signedInMakers = (models.namedModels ?? models.availableModels)().map((model) =>
      scoreMaker(model.provider, model.id),
    );
    const saved = await scoreQuestion({
      rubric: rubric.rubric,
      rubricHash: rubric.hash,
      builder: { provider: routed.provider, model: routed.model },
      facts: runScoreFacts(options.db, options.tasks, record),
      signedInMakers,
      models,
      decisions: options.models,
      signal: stopController.signal,
    });
    if (saved && ledger.recordScore(id, saved, rubric.rubric))
      options.tasks.refreshPresentation([id]);
  };
  const stop = options.tasks.onChange((change) => {
    for (const id of new Set(closedIn(change))) {
      void score(id).catch((caught) =>
        console.warn("[scores] scoring a closed task failed:", caught),
      );
    }
  });
  return {
    score,
    stop: () => {
      stop();
      stopController.abort();
    },
  };
}
