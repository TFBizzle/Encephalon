# Special crews

A special crew is a named specialist the first mate starts work with: a level, a reasoning effort, a preferred model and a playbook skill, which the app applies at the start so the first mate need not repeat them each time.
Which crew fits the work stays the first mate's judgment; the app never picks one.

## Where crews live

A runbook declares its crews in a file its manifest names with the optional key `crews`, such as `"crews": "crews.json"`.
The file is `{ "crews": [ ... ] }`, and each crew has:

| Field | Meaning |
| --- | --- |
| `id` | Lower-case words joined by hyphens, unique across the runbook. The first mate passes it as `crew`. |
| `name` | What a person calls the crew. |
| `when` | Words for the first mate: when this crew fits the work. |
| `project` | Optional repo id; the crew is on only for work in that project. Absent is every project. |
| `kind` | Optional work kind the crew is for, a hint the first mate reads. It selects nothing. |
| `level` | `Hard`, `Normal` or `Simple`, which the work routes at as high, medium or low. |
| `reasoning` | Optional reasoning effort (`low`, `medium`, `high`, `xhigh` or `max`). |
| `model` | Optional preferred model as `provider/model`. |
| `playbook` | The name of a skill in the same runbook's `skills` folder. |

`readCrews` (`src/core/runbooks/crews.ts`) checks the file when the runbook is read: it must be JSON of that shape, each id must be its own, and each playbook must be a skill the runbook serves.
A problem makes the runbook invalid, and its reason names the file; a duplicate id or a missing playbook also names the crew, and a shape problem names the path inside the file.
A crew belongs to a runbook that is on, so turning the runbook off turns its crews off.

## Starting work with a crew

`spawn_crewmate`, `create_task` and `update_task` take `crew`.
The host finds the crew among those on for the work's project (`Runbooks.crewsFor`) and refuses an id it does not find, naming the crews that exist.
The first mate reads the crews on for a project with `app_state` read `crews.on`.

The crew's facts land on the task's shape (`askWithCrew` and `shapeWithCrew`, `src/shared/crewStart.ts`):

- `crew` is the id.
- `intelligence` is the crew's level, unless the first mate asked for its own.
- `override_reasoning` is the crew's reasoning, unless the first mate named its own.
- `review_model` is the crew's preferred model.

`update_task` moves open work, one no crewmate has taken, to another crew, and an empty `crew` takes it off its crew.
A level, reasoning or model that still reads as the earlier crew's own follows the change, and one the first mate set differently stays.

## A preferred model never makes a start wait

The preferred model rides the preference a review's pick uses (`docs/routing.md`, "Choosing a model"): routing tries it first while it passes the ladder's own per-model checks, and otherwise chooses as usual and records why on the routing row.
That differs from a model the first mate names, which is a pin: the start waits for a computer that serves it.
The routing row's reasons carry `crew <id>` and either `preferred <model>` or `passed over the preferred <model>: <why>`.

## What the crewmate is told

The brief gains one host line, written from the record at every start, so a queued row reads the crew as it stands then: the crew's name and id and the skill that is its playbook, which the crewmate opens first.
A runbook's crew section may add a `crew` selector, a list of crew ids, so a section is served only to work started with one of them.
A playbook is a runbook skill, so it travels with the session and works on every computer that runs work.

## Where a task's crew shows

- The task's by-key read carries `crew`.
- `v_tasks_v1.crew` carries it for panels (`SQL_VIEWS_MINOR` 4, `docs/ui-plugins.md`).
- The routing row's reasons carry it.
