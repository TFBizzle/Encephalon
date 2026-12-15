Keep this repository current with the upstream project's stable releases, one release at a time. Each release is its own task with its own pull request.

## Find the release

1. Make sure a remote named `upstream` points at `https://github.com/infinitary-labs/infinitary-apps.git`. If it is missing, add it with `git remote add -t main --tags upstream https://github.com/infinitary-labs/infinitary-apps.git`, then `git remote set-url --push upstream DISABLED` so nothing can be pushed to it. Never push to `upstream`.
2. Fetch its tags: `git fetch upstream --tags --no-recurse-submodules`.
3. List the stable release tags: only names that match exactly `vX.Y.Z` (digits only, for example `v0.8.17`). Skip every tag with a suffix, such as `-alpha.N`. Never merge the upstream `main` branch or any other branch.
4. Take the oldest stable tag that is not yet an ancestor of `main` (`git merge-base --is-ancestor <tag> origin/main` fails). Compare by version number, not by date.
5. If another sync task (not this one) or a pull request for that tag is still open, for example waiting for the captain's yes or on a failing check, stop without a card or a new pull request.
6. If there is no such tag, stop at once. Raise no card and no note. Send the first mate one line saying no stable release is waiting, and nothing more.

## Merge it

1. On this task's own branch, created from `main` as for any task, merge exactly that tag: `git merge --no-ff <tag>`. Never merge a later tag in the same task, and never squash or rebase: the upstream release commits must stay in the history.
2. If several stable releases are waiting, this task takes only the oldest. The next daily run takes the next one.
3. Apply this project's own surface values to anything the release adds that names the upstream project's identity, such as new policy names, bundle identifiers, data folders and account names. Use the values the project already chose for the same kind of name in the files it already converted. Leave internal code names as they are. Message catalogs, prompts, runbooks and links to the upstream docs site stay as upstream wrote them.

## Conflicts

- The upstream logic wins: keep its behavior, data flow and core changes.
- This project's visuals win: keep its look, layout and components.
- When the upstream changes an original component that this project replaced and keeps unused, copy every new or changed call to the core into the replacement, and say so on the card.
- Never weaken, skip or delete a test to make a merge pass.

## Check it

1. Run `pnpm check:changed` bare, after the final file change.
2. List every file the merge adds or changes under `.github/workflows/`, with its path and whether it is new or changed, in the task's card and in the pull request. Do this even when the merge is clean and green. Actions workflows may need to be turned off or adjusted by name, which only the captain decides.

## Land it

Open the pull request from this task's branch. It must land as a merge commit, never squash and never rebase, so the upstream release commits stay in the history. The app picks the method the repository allows, so before you show the merge card check that the repository allows only merge commits (`allow_squash_merge` and `allow_rebase_merge` both false). If it does not, do not merge: ask first.

- No conflict, and every check passed: it merges on its own through this task's own Merging setting. Name the upstream version in the pull request title, for example `chore(sync): merge upstream v0.8.17`.
- You resolved any conflict, or any check failed: do not merge. Bring a card that shows what clashed, how you combined both sides, the check results and the workflow files from the list above. Nothing lands until the captain says yes. When a check fails after a clean merge, nothing lands and the card says which check failed.
