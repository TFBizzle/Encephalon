# Work starts with a named special crew

The captain asked for special crews: specialist crews a runbook declares, which the first mate delegates to by name (plan ENCE-137, part 3).

What changed for the first mate:

- `spawn_crewmate` takes a `crew` id. The host finds it among the crews on for the work's project, sets the work's level and reasoning from it unless the first mate named its own, and refuses an unknown id by naming the crews that exist. A crew's preferred model goes through the same preference path as a review's: it never pins the model and never makes a start wait.
- `create_task` takes the same `crew`, and `update_task` takes it on open work no crewmate has taken; an empty value takes the work off its crew.
- The `crews.on` app read lists the crews on for a project, with each one's `when` words, so the first mate judges which crew fits.
- A crewmate's brief gains one line naming the crew and its playbook skill.

Homes: the `crew` parameter's description on `spawn_crewmate` is the one home of the rule; `create_task` and `update_task` point at it. The `crews.on` read's `about` is the home of what the read lists.
The new descriptions grow the fixed context by about 120 tokens (characters / 4).
The words name no project's own setup, and a project with no crews sees only an unused optional parameter.
