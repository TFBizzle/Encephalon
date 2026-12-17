import type { TaskTime } from "@shared/taskTime";
import type { QuestionTurnsOptions } from "../session/questionTurns";
import type { AppDatabase } from "../storage/db";
import { DecisionStore } from "../storage/decisionStore";
import type { TaskRecord } from "../storage/taskRecords";
import { TaskSessionStore } from "../storage/taskSessionStore";
import { closedIn } from "../tasks/taskCloses";
import type { TaskService } from "../tasks/taskService";
import type { DecisionModels } from "./decisionModel";
import type { RunScoreFacts } from "./scoreFacts";
import { scoreMaker } from "./scoreMaker";
import { scoreQuestion } from "./scoreQuestion";
import { finalLessons, medianWorkingTime } from "./scoreRecordFacts";

type Rubrics = {
  scoring: (
    project?: string,
  ) => { rubric: Parameters<typeof scoreQuestion>[0]["rubric"]; hash: string } | undefined;
};

/** A closed task's working time as its close kept it (`task_time_totals`), or undefined when none was kept. */
function keptTime(db: AppDatabase, id: string): TaskTime | undefined {
  try {
    // i18n-exempt: SQL, never shown to a person
    const row = db
      .prepare(
        "SELECT total_ms AS totalMs, from_at AS fromAt, to_at AS toAt FROM task_time_totals WHERE task_id = ? AND lane = 'working'",
      )
      .get(id) as { totalMs: number; fromAt: number; toAt: number } | undefined;
    return row
      ? {
          from: row.fromAt,
          to: row.toAt,
          open: false,
          lanes: [
            {
              lane: "working",
              spans: [{ from: row.fromAt, to: row.toAt }],
              totalMs: row.totalMs,
            },
          ],
        }
      : undefined;
  } catch {
    return undefined;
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
  const reviews = events.filter((event) => event.kind === "review");
  const verdicts = reviews.flatMap((event) =>
    typeof event.data?.reviewVerdict === "string" ? [event.data.reviewVerdict] : [],
  );
  // i18n-exempt: SQL, never shown to a person
  const corrections = db
    .prepare("SELECT COUNT(*) AS n FROM decisions WHERE kind = 'correction' AND task_id = ?")
    .get(record.id) as { n: number };
  const empty: TaskTime = { from: 0, to: 0, open: false, lanes: [] };
  const working = keptTime(db, record.id)?.lanes[0]?.totalMs ?? null;
  return {
    closeReason: record.closedReason ?? "closed",
    corrections: corrections.n,
    freshTries: Math.max(0, sessions.filter((session) => session.began === "start").length - 1),
    escalations: events.filter((event) => event.kind === "escalated").length,
    reviewVerdicts: verdicts.length ? verdicts.join(", ") : null,
    reviewRounds: reviews.length,
    checkRepairRounds: record.delivery?.ciRounds ?? null,
    workingMs: working,
    medianWorkingMs: medianWorkingTime(
      record,
      tasks.list(),
      (peer) => keptTime(db, peer.id) ?? empty,
    ),
    lessons: finalLessons(tasks.reportEntries(record.id)),
  };
}

/**
 * Scores each crew task as it closes (docs/decision-models.md): one bounded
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
  const score = (id: string): Promise<void> => {
    const running = asked.get(id);
    if (running) return running;
    const work = scoreOnce(id);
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
    const signedInMakers = models
      .availableModels()
      .map((model) => scoreMaker(model.provider, model.id));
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
    if (saved) ledger.recordScore(id, saved, rubric.rubric);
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
