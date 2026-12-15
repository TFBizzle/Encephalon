Keep this repository current with the upstream project's stable releases, one release at a time. Each release is its own task with its own pull request.

## Find the release

1. Make sure a remote named `upstream` points at `https://github.com/infinitary-labs/infinitary-apps.git`. If it is missing, add it. Set its push address to `DISABLED` so nothing can be pushed to it. Never push to `upstream`.
2. Fetch its tags: `git fetch upstream --tags --no-recurse-submodules`.
3. List the stable release tags: only names that match exactly `vX.Y.Z` (digits only, for example `v0.8.17`). Skip every tag with a suffix, such as `-alpha.N`. Never merge the upstream `main` branch or any other branch.
4. Take the oldest stable tag that is not yet an ancestor of `main` (`git merge-base --is-ancestor <tag> origin/main` fails). Compare by version number, not by date.
5. If there is none, stop at once and report nothing: no card, no note, no message.

## Merge it

1. On this task's own branch, created from `main` as for any task, merge exactly that tag: `git merge --no-ff <tag>`. Never merge a later tag in the same task, and never squash or rebase: the upstream release commits must stay in the history.
2. If several stable releases are waiting, this task takes only the oldest. The next daily run takes the next one.
3. Apply this project's own values to anything the release adds that names the upstream project's identity, such as new policy names, domains, bundle identifiers, data folders, account names or words a person reads. Use the values the project already chose for the same kind of name in the files it already converted, and add the same words to every language catalog. Leave internal code names as they are.

## Conflicts

- The upstream logic wins: keep its behavior, data flow and core changes.
- This project's visuals win: keep its look, layout and components.
- When the upstream changes an original component that this project replaced and keeps unused, copy every new or changed call to the core into the replacement, and say so on the card.
- Never weaken, skip or delete a test to make a merge pass.

## Check it

1. Run `pnpm check:changed` bare, after the final file change.
2. List every file the merge adds or changes under `.github/workflows/`, with its path and whether it is new or changed, in the task's card and in the pull request. Do this even when the merge is clean and green. Actions workflows may need to be turned off or adjusted by name, which only the captain decides.

## Land it

Open the pull request from this task's branch and land it as a merge commit (never squash, never rebase).

- No conflict, and every check passed: it merges on its own through this task's own Merging setting. Name the upstream version in the pull request title, for example `chore(sync): merge upstream v0.8.17`.
- You resolved any conflict, or any check failed: do not merge. Bring a card that shows what clashed, how you combined both sides, the check results and the workflow files from the list above. Nothing lands until the captain says yes. When a check fails after a clean merge, nothing lands and the card says which check failed.
