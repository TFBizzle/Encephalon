# Run scores

When a crew task closes, one bounded question scores it against a rubric a runbook declares.
The score is a fact on the task's record; it routes nothing and is never shown as a verdict.

## What turns it on

A runbook's manifest may declare `scoring`, a path to a `rubric.json` inside the runbook.
The rubric names parts (id, name, maximum, and what full, half and zero mean) whose maximums sum to 10.
The file is checked whenever the runbook is read (`src/core/runbooks/scoringRubric.ts`); a rubric that is not a plain file in the runbook, or whose parts do not sum to 10, refuses the runbook.
No runbook that is on declares one means no scoring.
Scoring is also the default-on use "run-score" in Settings, Intelligence, Uses.

## What is scored

A task that closes with a crewmate session and is not a review task, once.
The closed task's newest routing row names the builder.

## Who scores

One question per rubric part, asked together, of the cheapest routable model whose maker differs from the builder's.
A maker is known only from a first-party provider or a published owner namespace (`scoreMaker.ts`); a model whose maker cannot be named is never a scorer and never proves a maker is absent.
The builder's own maker scores only when every signed-in model is of that maker, and the row records why.
Usage books under the purpose `run-score`, never the task.

## What it is handed

Only record facts (`scoreFacts.ts`): close reason, captain corrections, fresh tries, escalations, review verdicts and rounds, check repair rounds, working time against the median of finished tasks of the same kind and project, and the final report's Lessons line.
A fact that names cost, tokens or model size is left out.

## Where it is kept

One `score` row per task in the decisions ledger (parts, total, rubric hash, scorer, builder), written once and validated against the rubric: each part within its maximum, the total their sum.
It shows in the task record's facts, in the tasks tool's by-key read, and as `score` and `score_parts` in `v_tasks_v1`.
