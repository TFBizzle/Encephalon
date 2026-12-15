# Contributing

Encephalon is a public fork of Infinitary, maintained by TFBizzle. It does not take outside contributions: pull requests from people outside the project are not accepted, and no contributor agreement applies (see [CLA.md](CLA.md)).

Changes to Encephalon are made by its maintainer and the crew that works for them. Infinitary's own changes come in from its public repository, [`infinitary-labs/infinitary-apps`](https://github.com/infinitary-labs/infinitary-apps), and are merged in as described in [`docs/encephalon/2-fork-and-workflow.md`](docs/encephalon/2-fork-and-workflow.md).

## Infinitary's Careful review

A change to Encephalon is reviewed at the Careful rigor level before it merges: an independent review, and live validation that the review accepted, of the newest version of the change. Each later push is reviewed and validated again.

## How the code is worked on

[`AGENTS.md`](AGENTS.md) and the pages under [`docs/`](docs/README.md) that it points to are the project's account of how it is built, tested and released. The short version:

- Before merge, finish the smallest relevant proof for the current version; [`docs/testing.md`](docs/testing.md) says what each change runs and where.
- Weakening, skipping or deleting a test that was there before the change requires the maintainer's approval.
- Passing checks never grants merge permission.
- All UI work follows the design skill under `.claude/skills/infinitary-design/`.
- Commit subjects and pull request titles use `type(scope): summary` or `type: summary`, optionally with `!` and a `BREAKING CHANGE` footer. Types are `feat`, `fix`, `chore`, `test`, `refactor`, `docs`, and `perf`; scopes are open-ended. `feat`, `fix` and breaking changes drive release versions, so do not call a fix a feature to force a release.
- A pull request says why it is needed, what changed, what stood before and after, how it was verified, its risks, required actions and unfinished work.
- A change people using the app will notice adds a note under `release-notes/changes/`, or an exclusion with a reason when they will not (see [`docs/release-notes.md`](docs/release-notes.md)).

## Reporting a security issue

Report it privately at https://github.com/TFBizzle/Encephalon/security/advisories/new rather than opening an issue.
