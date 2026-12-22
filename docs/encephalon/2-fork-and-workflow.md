# Encephalon planning · Fork setup, update factory and ways of working

Part of the Encephalon planning docs (4 files, in `docs/encephalon/`).
Start with 1-overview.md.

Sections are numbered §01 to §12; a reference such as "see 03" or "(11, A)" means that section. §01 in 1-overview.md; §02 in 1-overview.md; §03 in 2-fork-and-workflow.md; §04 in 2-fork-and-workflow.md; §05 in 3-infrastructure.md; §06 in 3-infrastructure.md; §07 in 3-infrastructure.md; §08 in 4-conversion-and-interface.md; §09 in 4-conversion-and-interface.md; §10 in 1-overview.md; §11 in 4-conversion-and-interface.md; §12 in 2-fork-and-workflow.md.

## §03 · Fork setup

Status: **Decided**; the identity rename itself is detailed in 11 · Last updated: 2026-12-09

### Repository

- **Decided:** a public repository named `Encephalon` (`TFBizzle/Encephalon`) on the captain's GitHub account, created 2026-12-09.
- It is a copy, not a GitHub fork, so its pull requests and its visibility are its own.
- Kun's repository is added as a second remote named `upstream`, for pulling only.

#### Setup steps

1. Done: `TFBizzle/Encephalon` exists.
2. **Before pushing anything**, turn GitHub Actions off for the new repository (Settings → Actions → Disable actions).
   Kun's 42 workflows (45 on his main) would otherwise run on the captain's account (see 05).
3. Copy the full history:
   ```sh
   git init --bare kun.git
   infinitary-load-axi run --processors 2 --memory-mib 2048 -- \
     git -C kun.git fetch https://github.com/infinitary-labs/infinitary-apps.git \
     'refs/heads/main:refs/heads/main' 'refs/tags/*:refs/tags/*'
   git -C kun.git rev-parse 'v0.8.16^{commit}'
   #   must print c9229d1e0a6e202b149d770233681644d402ceb4
   infinitary-load-axi run --processors 2 --memory-mib 2048 -- \
     git -C kun.git push https://github.com/TFBizzle/Encephalon.git \
     'c9229d1e0a6e202b149d770233681644d402ceb4:refs/heads/main' 'refs/tags/*:refs/tags/*'
   rm -rf kun.git
   ```
4. In Infinitary's own project folder, add upstream and block pushing to it:
   ```sh
   git remote add -t main --tags upstream https://github.com/infinitary-labs/infinitary-apps.git
   git remote set-url --push upstream DISABLED
   git fetch upstream --tags
   ```
5. Keep Kun's `LICENSE` and `NOTICE`; add Encephalon's copyright line (see 02).
6. Add these docs under `docs/encephalon/`.
   Run `node scripts/reflow-docs.ts --write` first; leave out `repo-files/`.

Step 4 gives Infinitary's own project folder the `upstream` remote.
If it is ever missing, the sync rule adds it again, read-only (04).

### Branches

Corrected 2026-12-09: an earlier plan had a fixed `upstream-sync` branch; it would be refused by batching.

| Branch | Purpose |
| --- | --- |
| `main` | The product: Kun's code plus Encephalon's changes |
| task branches | Every change, including each upstream sync, on the task's own branch created by Infinitary. Under Kun's batched workflow (12) only a task's own branch can join a batch, so there is no fixed sync branch |

### The profile

**Decided:** every place Encephalon differs from Infinitary by an on or off choice is one value in one Encephalon-owned file, `packaging/encephalon-profile.json`, and nowhere else but one: `ANNOUNCE_RELEASES` stays a constant in `scripts/release-announce.ts`, which no app reads.
The shared code keeps upstream's logic and reads its switch from the active profile (`src/shared/encephalonProfile.ts`), so a sync never clashes with a switch and no test carries a workaround for one.

| Value | What it switches | Encephalon | Upstream |
| --- | --- | --- | --- |
| `offerPhoneApp` | `OFFER_PHONE_APP`: + A phone, `link --phone`, the first mate's phone card | off | on |
| `linkUpstreamSite` | `LINK_UPSTREAM_SITE`: the privacy policy and the allowance reader's format page | off | on |
| `promoteUpstream` | `PROMOTE_UPSTREAM`: the star ask and the follow-on-X line | off | on |
| `offerMoveFromFirstmate` | `OFFER_MOVE_FROM_FIRSTMATE`: the move from kunchenguid/firstmate | off | on |
| `runbooksStartingOff` | built-in runbooks that start off in this build, whatever their manifest says | `feedback`, `from-firstmate` | none |
| `tapChannels` | the channels whose release publishes on the product's Homebrew tap | none | alpha, stable |
| `oldCaskChannels` | the channels whose release also switches Firstmate 3000's cask | none | alpha, stable |

The file holds both sections, `encephalon` and `upstream`, with the same keys.
A packaged app fails closed: it ignores every setting and reads the `encephalon` section.
A run that is not packaged (a development run, a unit, browser or end-to-end test) reads the `upstream` section only when `INFINITARY_PROFILE=upstream` names it, which the vitest global setup and `tests/e2e/launch.ts` set by default, so the tests are upstream's own and a test of Encephalon's values asks `profileFor({ packaged: true, ... })` or names `INFINITARY_PROFILE=encephalon`.
The main process passes the choice to each page (`--inf-profile=upstream`) and the preload marks the document (`data-profile`), and only for a run that is not packaged.
A release always reads the `encephalon` section: `scripts/resolve-release.sh` reads `tapChannels` and `oldCaskChannels` from it.
`src/shared/encephalonProfile.test.ts` checks that every switch is off in a packaged-mode run, with the executable named as the app's own.
A new Encephalon switch is a new key in both sections and a line in that test, never a constant of its own.
`packaging/tap-channels.json` and `packaging/old-cask-switch.json` are gone: a sync that brings a change to `packaging/old-cask-switch.json` keeps the file deleted and carries the change into the profile only when it should.

### Rules adopted from Kun

**Decided:** keep his `AGENTS.md`, `docs/`, `primitives/README.md`, checks, test rules and delivery workflow unchanged.
Workers on Encephalon follow them exactly as they would on Infinitary.
The exceptions are only the items below that point at Kun's own accounts.

### Identity rename

The build must have its own name, app ID and data folder before it is first run on a Mac that also has Infinitary, or the two will share saved data.

#### Known locations

| What | Where | Change to |
| --- | --- | --- |
| Identity table (bundle ID, app names) | `src/shared/codeNames.ts`, the values of `APP_IDENTITIES.inf` only | Encephalon values (see warning); bundle ID `com.tfbizzle.encephalon` (11, A1). `OWN_IDENTITY`, `OWN_SPELLING`, `SPELLINGS`, `LONG_SPELLING` and the `fm` entry stay as they are. |
| Data folder names | `src/shared/userDataFolders.ts` (`RELEASE_USER_DATA_FOLDER`, `DEV_USER_DATA_FOLDER`) | `encephalon`, `encephalon-dev` |
| Packaged app ID and product name | `electron-builder.yml` (and `electron-builder.dev.yml`, `.linux.yml`, `.win.yml`)<br>`package.json` `name` (`infinitary` → `encephalon`). Electron takes the app's name from it. That name sets Chromium's Keychain item, the Windows install folder and the updater cache.<br>`electron-builder.yml` `mac.identity`, which `tests/release-contract.test.ts` ties to `release-identity.json`'s `signer` and `teamId`. | `com.<captain>.encephalon`, Encephalon |
| Signing identity the updater trusts | `packaging/release-identity.json` (`teamId`, `acceptedTeamIds`, `signer`, `bundleId`) | The captain's Apple team (see 07) |
| Update feed | `packaging/release-source.json` (`repository`, `downloadBase`, `releasePage`) | Encephalon's own repo, with its update feed on the Mac mini's Tailscale address (07, 11 B1) |
| Background service labels | Derived from the bundle ID (`com.getinfinitary.infinitary.work`, `.run`, `.fseventsd-restart`) | Follow the bundle ID |
| Secrets item names | `src/main/host/nativeSecrets.ts` (`SECRETS_CUSTODY_NAMES`, `SECRET_APPROVER_NAMES`, `SECRET_STANDBY_NAMES`), `src/main/host/linuxSecretCustody.ts` (`LABEL`) | Encephalon Secrets, Encephalon Secret Approvals, Encephalon Standby Secrets, each with its (development) twin. |
| Kun's hosted services | `push.getinfinitary.com`, `diagnostics.getinfinitary.com`, `docs.getinfinitary.com`, usage stats host | Point at Encephalon's own or switch off |
| iPhone app bundle IDs | `com.getinfinitary.app.*` in `ios/` | Encephalon's own (later) |
| User-facing word "Infinitary" | The message catalog in `src/shared/i18n/messages/` (12 languages on main; 11 on stable v0.8.16, where Russian is not yet in) | Encephalon |

#### Warning: do not add a new spelling

The identity table supports several "spellings" because Infinitary was once renamed from Firstmate 3000.
An app automatically **moves an older spelling's data folder into its own** on first run (`src/core/folderMove/`).
Adding an Encephalon spelling after Infinitary's would move the captain's real Infinitary data into Encephalon.
Change the existing `inf` entry's values instead.

#### Open task

- [ ] A worker maps every place the identity is set (start from `docs/infinitary-rename.md`, which records the last rename), confirms the approach above, and proposes the exact change on a card before anything is renamed.
- [x] A plain `pnpm dev` opens the same `encephalon` saved data as an installed Encephalon, apart from an Infinitary install's.
  Setting `INFINITARY_USER_DATA_DIR` to an empty folder still gives a run throwaway data.

### Done when

- [ ] The repo exists with full history and upstream tags
- [ ] Actions disabled before first push
- [ ] Push to upstream blocked
- [ ] Identity renamed and verified on a Mac that also has Infinitary installed
- [ ] These docs committed under `docs/encephalon/`


## §04 · Update factory

Status: **Decided** · Last updated: 2026-12-21

The update factory keeps Encephalon current with Kun's Infinitary without the captain doing the merging.

### Decisions

| Question | Decision |
| --- | --- |
| What counts as an update | Kun's **stable releases only**. Not alphas (`vX.Y.Z-alpha.N`), not his `main` branch. |
| What gets merged | The exact code of the release tag (`vX.Y.Z`), so Encephalon always knows which Kun version it is built on. |
| How often | A **daily rule committed in the repo** (`.infinitary/rules/`), not a rule set up only in the app. |
| Clean merge that passes the upstream gate | Lands in `main` with no click, as a merge commit, once `gate.mjs land` passed at its final commit, and the Mac app is then built and signed (see "The upstream gate"). Shows in the activity feed with Kun's version number. The sync task merges on its own through its own Merging setting, and passing changes merge on their own while the project's autonomy is on (12) |
| Clean merge that the gate stops | Merge card to the captain naming each rule, reviewer concern or check that stopped it, declared asks first. Lands only on the captain's click. |
| Conflict | The worker resolves it itself, takes it through the gate, then brings a merge card declared asks first, showing what clashed, how it combined both sides and the gate's results. Lands only on the captain's click. |

### Warning: merge path

Each sync must reach `main` as a **real merge commit** that keeps Kun's release commits in `main`'s history.
Kun's batched workflow rewrites changes as single commits and would break this.
See 12, "Blocker found in verification", before switching the rule on.

**Decided (2026-12-09):** merge path A, one pull request per change with merge commits only (12).

### How it works

1. Once a day the repo rule wakes the first mate.
2. A worker fetches upstream tags and finds the newest stable release not yet merged.
3. If there is none, it stops and reports nothing.
4. It merges that tag on the task's own branch, created from `main` by Infinitary as for any task.
   No fixed sync branch: each sync is its own task with its own pull request (merge path A, 12).
5. It takes the merge through the upstream gate, below.
   Until the merge, it never installs or runs the release itself: the release's code first runs on GitHub's own machines.
6. Clean and through the gate, as `gate.mjs land` reads it at the final commit: it is merged into `main` by a merge commit, through its own pull request (merge path A, 12).
   Otherwise its merge card declares asks first and waits for the captain's click, as in the table above (see "Whether a sync merges on its own").
7. If several stable releases have come out since the last merge, it merges them one at a time, oldest first.

### Conflict rules for the worker

- Kun's logic wins: keep his behavior, data flow and core changes.
- Encephalon's visuals win: keep Encephalon's look, layout and components.
- When Kun changes an original component that Encephalon replaced (kept unused, see 08), copy any new or changed calls to the core into Encephalon's replacement, and say so on the card.
- Never weaken or delete a test to make a merge pass.
- A clash on a change Encephalon carried itself (trailer `Encephalon-carried: yes`) or cherry-picked from Kun (`-x` line `cherry picked from commit`) takes the release's side when the release brings that fix itself.

### Shared fixes: look upstream first

Before fixing code Encephalon shares with Kun, run `node scripts/encephalon/upstream-fix.mjs <paths...>`.
It lists Kun's main commits since the last merged stable release that touch those paths, with each one's age and the first stable release holding it, and reads only the upstream remote.
A commit's age counts from when this repository first fetched it, not from the date its author wrote.
If Kun has the fix, wait for its release, or cherry-pick it with `-x` once it is 3 days old by that count.
Otherwise fix it here and add the trailer `Encephalon-carried: yes` to the commit.

### Generated files

A merge or rebase that clashes in a file marked `linguist-generated` (in `.gitattributes`) is settled by `scripts/encephalon/sync-generated.ts`, not by hand.
Run it in the working copy, from the root, in three steps:

1. **Take the incoming side** of every conflicting file that the branch's own `.gitattributes` (HEAD) marks generated: the merged-in branch in a merge, `main` in a rebase onto `main`.
   This step runs git only and loads no module from the tree.
   A file the incoming side deleted stays unmerged and is listed, never guessed at.
2. **Resolve everything else by hand**, as the conflict rules above say, then run the script again.
3. **Regenerate once**, when no conflict is left: the batch's generators (`scripts/batch-regenerate.ts`) run on the tree and the files they change are staged.
   A generator that changes a file not marked generated stops the step, with nothing staged.
   Commit the staged files with the merge or rebase.

With no merge or rebase in progress, the script runs only step 3, so a crewmate can run it after a rebase or merge went through.
`android/` and `ios/` are not edited by hand.
A crew merge or rebase regenerates their generated files in step 3; a sync keeps the release's copies, as described below.

An upstream sync runs step 1 only, with `--take-only`, because the sync rule forbids running a release's code on this computer.
It runs the script from a copy taken from `origin/main`, outside the working copy:

```sh
git archive origin/main package.json scripts/encephalon | tar -x -C <folder>
node <folder>/scripts/encephalon/sync-generated.ts --take-only
```

A sync keeps the release's copies of its generated files and never regenerates them on this computer.

### Generated files in a sync

A release carries upstream's generated files, which leave out Encephalon's own messages, so the pull request's words check fails on them.
While a sync's pull request is open, `.github/workflows/sync-regenerate.yml` runs `scripts/batch-regenerate.ts` on its head on GitHub's machines, never on a work computer.
When the generators change files marked `linguist-generated`, it pushes one regenerated commit to the sync's branch.
It starts from the default branch's copy, runs the release's generators in a job with a read-only token, and pushes from a second job that runs none of the release's code and takes only files the default branch's `.gitattributes` marks generated.
A push with the workflow's own token starts no pull request check, so the sync re-pushes that commit under a new id, and its fixed rules run again with a new label for it, as "The upstream gate" says.
The re-pushed commit keeps the regenerated trailer, so the workflow leaves it alone.

### The sync recipe

The fork's differences from a release are replayed once, by `scripts/encephalon/sync-recipe.ts`, on the merged tree before the sync's first push, in place of redoing them by hand.
Its list is `scripts/encephalon/sync-recipe.json`: every rename names its files or lines, its reason and where the fork decided it, and none is a blanket replace.
The sync keeps `main`'s copy of both files and runs the script from its own folder, so a release cannot change what the recipe rewrites.

| Step | What it does |
| --- | --- |
| renames | Applies the listed renames to the lines the release added or moved (tests, and the few listed places), and to nothing else; it leaves lines the surface rules keep as history or parked, and files holding a NUL byte; a cap on edits stops a rename that reaches too far |
| profile | Checks the switch profile (both sections agree, no switch is hard-coded again, no folded-in file is back) and the language catalogs (every key, placeholder and plural selector the English holds, no key it lacks, every reworded product name) |
| generated | Lists unmerged paths and conflict markers in any file outside `tests/`; regenerating stays on GitHub |
| surface | Runs the surface-name check and lowers ledger rows the renames emptied, never raises one |

`node scripts/encephalon/sync-recipe.ts --base origin/main` edits and exits 3 so the edit is committed, or exits 3 with items only a person can settle; `--check` writes nothing.
Exit 1 means the edit cap was passed and nothing was written; raising the cap is a change to `main`.
It reads the tree as text and runs nothing from the release.

It cannot cover words a person must write in a language catalog (it lists the missing ones), test edits that follow an upstream API change, and any name the list does not hold yet; a gap found by hand is added to the list in the same change.

### The upstream gate

**Decided (2026-12-17):** a release merges on its own only when it passes four checks on its final commit; otherwise the sync asks the captain and names what stopped it.
This replaces "a clean merge with passing checks merges on its own".

A release is code nobody here wrote, and it ends up in the app the captain signs.
Before the gate, a release was fetched by tag name, installed and tested on the Mac that signs, judged by its own `ci.yml`, and merged with nobody reading it.

| Check | What it does | Where it runs |
| --- | --- | --- |
| 1. The wait | The release must have been published upstream at least 3 days ago, counted from GitHub's own published time or the tag's commit, whichever is later. A younger release is left for a later daily run, with no card. | The sync task, and GitHub |
| 2. The fixed rules | `scripts/encephalon/gate/gate.mjs rules` compares the merge with `main` and asks on any rule in the list below. It reads commits through git and runs nothing from the release. | The sync task before its first push, and GitHub's check "Pull request · Upstream gate" on the pull request |
| 3. The review | Two models from different makers, neither the one that merged, each read every changed line as text against a checklist. `gate.mjs packet` cuts the diff into hashed parts and `gate.mjs review` passes only when both makers passed every part of that exact commit. | Reviewer tasks the sync starts |
| 4. The tests | The pull request's checks, the three the rule set requires among them. | GitHub's own machines |

After a merge that passed, or one the captain let through, the sync ends with a feed release (`3-infrastructure.md`, "Releasing to the feed"): it tags the next `encephalon-v` patch, builds Windows and Linux on GitHub, takes the downloads and asks the captain's go on one card.
**Decided (2026-12-21):** a merged release reaches the captain's computers only after that go, so every Infinitary update Encephalon takes in is offered by Check for updates after one yes, and nothing releases to the feed on its own.
On the go, `scripts/encephalon-release.mjs release --go` builds, signs and notarizes the Mac app from a fresh clone of the tag and places the feed's files.
The release keychain's password comes from the app's Secrets (`3-infrastructure.md`, "The release keychain"), which the captain's go and their standing approval of that secret let run.

The fixed rules, each one an ask:

- **What the app trusts or how it is signed** changes: `packaging/`, `electron-builder*.yml`, `src/shared/releaseRequirement.ts`, `src/core/update/`, `src/main/compileCache.ts`, the signing and notarizing scripts, and the fork's own `scripts/encephalon*`.
- **The gate, the project's settings or the crew's instructions** change: `.infinitary/`, `scripts/encephalon/gate/`, `AGENTS.md`, `CLAUDE.md`, `.claude/`, the gate's workflow and the event policy file.
  This rule also reads what upstream changed since the last release merged, so an edit the sync left out of the merge still asks.
  The sync always keeps `main`'s copy of `.infinitary/`, `scripts/encephalon/gate/`, and the surface-name check and its ledger (`scripts/encephalon/surface-names.ts` and `.ledger.json`), and the sync recipe and its list; an upstream edit there never arrives with a release.
  The surface-name check is not a fixed rule here: the sync runs it on the merge commit and reads its unclassified names, so a name a release adds stops the sync before review.
- **A `.gitattributes` file** changes at any depth, or `main`'s own already names a merge driver, a filter or a hidden diff.
  One line there can turn the next conflict into a clean merge or keep a file out of a diff.
- **An install script** changes: a lifecycle script of any `package.json`, a file the root install scripts run, the packages allowed to run their own (`allowBuilds`), or the package manager's version.
- **A package** is new and was published under 3 days ago, is not on the npm registry under the hash the registry gives, changes what an existing version resolves to, or has a known advisory.
  `.npmrc`, a pnpm hook file, a submodule, and the Go modules and toolchain the Mac build fetches (`go.mod`, `go.sum`, `scripts/build-tailscale.ts`) ask on any change, since no rule reads inside them.
- **A workflow or project action** is new, changes when it starts, gains a write right, a secret, a runner that is not GitHub's own or a new outside action, or names a job after the gate's check.
- **A secret or hidden code**: an added line shaped like a credential, text-direction marks, a new symbolic link, or a changed file that is neither text nor a picture, font or recording.
- **The release itself** is not one published stable release: several at once, a tag upstream never published, or upstream commits that belong to no release.
- **The gate could not finish**, such as a registry that did not answer.

When a rule trips, the sync asks before it pushes anything.
On the captain's yes it pushes and adds the label `gate-ok-` plus the first 12 characters of the commit to the pull request; GitHub's check accepts that label only for that commit and only when the repository's owner added it.

The gate's own files are Encephalon's alone: `scripts/encephalon/gate/`, `.infinitary/rules/upstream-sync.md` and `.github/workflows/upstream-gate.yml`, with `tests/upstream-gate.test.ts` and `tests/upstream-gate-rules.test.ts`.
The sync runs the gate from `main`'s copy, and the GitHub check starts on `pull_request_target`, so both use `main`'s version however a release changed its own.
The check reads the script at `main`'s current commit, never at the base commit GitHub records for the pull request, which stays where it was when `main` moves and so can predate the gate or its newest rules.
It compares the pull request from the newest commit of `main`'s own line that the pull request holds, so what `main` gained since, a merged release included, is never read as the pull request's own, and a release the pull request merged by itself is still read when `main` has merged the same one.
Its clone is whole, file contents included: without them the gate fetches each changed file on its own, which on a release takes nearly all of the job's 20 minutes.

**What the gate does not do.**

- It does not show that a release is safe.
  A well-hidden change in ordinary app code can wait three days, trip no rule and pass two reviewers.
- With the rule list as chosen, most releases ask: each of upstream's last four stable releases changed `.claude/`, `electron-builder*.yml`, `packaging/` and `src/core/update/`, and three of the four changed `AGENTS.md`.
  Narrowing a rule is the captain's decision.
- The review is large: upstream's v0.8.19 changes 2,331 files and makes a packet of 89 parts and 265,000 lines, read twice.
- The review's makers and verdicts are what the reviewer tasks report.
  `gate.mjs review` checks that the reading was complete for the exact commit, never the reading itself.
- The fixed rules read the npm lockfile only.
  Gradle and Swift packages are left to the review; phones are parked (12).
- GitHub's check can be met by any job of the pull request that holds a write right on statuses or checks, since the rule set accepts whatever GitHub Actions reports under that name.
  That is why the rules run before the first push and ask on a new write right, and why the sync's own run decides, not the check.
- Building on its own means the release's install scripts and build run in the captain's account on the Mac that signs, after the gate and before the keychain opens, and the key signs with no click.
  A program already running as the captain could sign while the keychain is open.
- The limits under "Guards on main" hold here too: a crewmate that is misled can add the label or change the rule set.
- Holding a merge for the captain's click is the worker's step: `gate.mjs land` gives the answer, but a merge card shown without asks first merges on its own, since GitHub's checks cannot tell and the app has at most the card's words to go on.

### Whether a sync merges on its own

The sync merges on its own only when no merge on its branch needed a hand, the fixed rules passed at the final commit without the label, two makers passed the review of that commit, and every check passed.
The app never merges at a failed or pending check; `gate.mjs land` reads the other three from git and from the gate's own output, never from the worker's account:

- **A hand on a merge.**
  Each merge commit the branch adds is merged again from its two parents with `git merge-tree`; one that git cannot make by itself is one a hand resolved, and its files are listed.
  Merges upstream made inside its own release are left out, and a merge of more than two parents asks.
- **The fixed rules.**
  The rules' JSON must be of the final commit, read against a base on `main`, with a pass and no owner's label.
- **The review.**
  The packet must be of the same commit and base, and `gate.mjs review` must pass on the answers.

Exit status `0` is the one answer that lets the sync merge on its own.
Any other answer prints an `asks first:` line, and the sync's merge card declares asks first with it.
On a task that merges on its own, the app merges from a merge card as the card goes up: it does not read these facts, only the card's asks first is sure to keep the merge for the captain's click, and changing the task's Merging after the card is up comes too late.

### Permissions to set in the app

Files in `.infinitary/` can declare a rule but never grant permissions.
In Infinitary's Settings → Projects → Encephalon:

- [ ] **Merging**: leave the project's autonomy on, so a change that passes merges on its own.
  This setting covers the whole project, including the captain's own changes.
  **Decided (12):** each daily sync task merges on its own through its own Merging setting, which overrides the project's.
- [ ] Turn the rule on in Settings once the change that adds it reaches the default branch; it arrives turned off, as a draft.
  A later edit to its files applies on its own through any merge the app makes, since every such merge counts as the captain's (`docs/project-files.md`, "Which text runs").
  Settings shows Apply only for a merge made outside the app.

### Facts this design relies on (checked in the code)

- Repo rules support only time schedules (`every`, `daily`, `weekly`, `once`), not event triggers.
  Minimum interval is 15 minutes.
- Rules are read from the default branch only and run only once approved.
- A daily rule without a time zone runs in the home computer's time zone.
- The app can also listen for "A release is published" in another person's repository, but only as an in-app rule.
  Not used, by decision.

### Draft rule

The rule is committed at `.infinitary/rules/upstream-sync.json` and `.md`.
It arrives turned off; the captain turns it on after the baseline.


## §12 · Ways of working

Status: **Decided** · Last updated: 2026-12-09

**Decided:** Encephalon is developed exactly the way Kun develops Infinitary.
Only the visuals and UI differ from his project.
Wherever this section and Kun's docs could disagree, Kun's docs win, except for the items that point at his accounts (11).

### The tool used to build Encephalon

**Decided:** build Encephalon with the **official Infinitary app** installed on the Mac Mini, at least at first.
Encephalon is a project inside it like any other.

- Official Infinitary on the Mac Mini is the home.
  The work computers (06) join that home.
- The daily sync rule (04) lives in Encephalon's repo and runs in the official app.
- When testing Encephalon from source, a plain `pnpm dev` opens the installed app's `encephalon` saved data; set `INFINITARY_USER_DATA_DIR` to an empty folder when a test needs throwaway data.
- **Later:** once Encephalon is renamed and stable, it can become the home and build itself.

### How changes merge: one pull request per change

**Decided (2026-12-09): Option A**, one pull request per change with merge commits only (see the blocker below).
Every change, each daily Kun sync included, merges as its own pull request with a merge commit.

Settings to set:

- [ ] GitHub, `TFBizzle/Encephalon` → Settings → General → Pull Requests: keep "Allow merge commits", turn off "Allow squash merging" and "Allow rebase merging".
  Add no branch rule that requires linear history.
- [ ] Infinitary, Settings → Projects → Encephalon → Where changes go: pull requests (not batched).
- [ ] Keep **Require pull request checks** on, so merges wait for the checks GitHub runs (05).

### Guards on main

The repository has one rule set, "Guard main", on the default branch, with no bypass for anyone, the owner included:

- `main` cannot be deleted or force-pushed.
- A change reaches `main` only through a pull request, by a merge commit.
  No approving review is required, because the sole maintainer cannot approve their own pull request.
  The extra approval GitHub offers for commits it cannot attribute to an account is off: the crew's commits carry a placeholder address, so it would ask for an approval nobody can give.
- Four checks must pass on the pull request, each accepted only from GitHub Actions, never as a commit status an outside token posts: "Pull request · Code checks (Linux)", "Pull request · Tests a change reaches (Linux)", "Pull request · Build and critical path (Linux)" and "Pull request · Upstream gate" (04, "The upstream gate").
  A change that renames one of these jobs in `ci.yml` or `upstream-gate.yml` changes the rule set's list in the same piece of work, or no pull request can merge.
  The gate's check always runs `main`'s copy of `upstream-gate.yml`, so a fault there fails it on every pull request, the one that repairs it included: the repair takes the check off the rule set's list, merges, and puts it back.
- The gate's check starts on `pull_request_target`, which GitHub runs in a public repository only under an Actions event policy: the repository keeps the policy "From-main pull request checks", whose body is `.github/actions-event-policy.json` (`docs/public-ci.md`, "The pull request event policy").

Dependabot alerts are on; GitHub's own security updates stay off (`docs/public-ci.md`, "New security alerts").

**What the rule set does not do.**
It does not hold against a crewmate that is misled, and it does not end the risk that a crewmate's shell pushes to `main` on its own.
A crewmate's shell can obtain the GitHub sign-in, which has administrator rights here, and the app's GitHub write tool changes or deletes a rule set on the task's own project without a click.
Either one can remove the rule set and then push, and a pull request can also carry its own `ci.yml` whose jobs keep the three names and check nothing.
The rule set stops mistakes and plain pushes; closing the hole takes the code fixes: a sign-in helper that answers only for the task's own remote and branch, and a write tool that waits for the owner's click on rule sets, keys, collaborators, settings and workflow files.

**Chosen earlier, then replaced by Option A:** Kun's batched pull requests, as his own repository does (`AGENTS.md` rule 7, `docs/forge.md` "Batches of your own", `docs/testing.md` "The swept batch").

How batches work:

1. A change is a task's pushed branch with no pull request of its own.
   Each push runs that branch's checks.
2. The merge card's click (or the standing permission) puts the change in line.
3. The home combines the line into one batch pull request, one commit per change, and merges it once its checks pass.

### Blocker found in verification: batches break upstream syncs

**Decided earlier:** batched pull requests, Kun's way.
**Found 2026-12-09:** this cannot carry the upstream sync safely.

- A batch rewrites every change as **one new single-parent commit** on top of `main` (`docs/forge.md`: the combine "writes one commit per change on top" with `merge-tree` and `commit-tree`).
- An upstream sync is a merge of Kun's release tag.
  Rewritten as a plain commit, `main` no longer contains Kun's commits, so Git cannot tell which release is already merged.
- Every later sync would then re-merge against an old base and conflict on every line Kun changed again.
  The conflicts grow with each release.
- Kun never meets this because his repository has no upstream.

**Decided (2026-12-09): Option A.**

| Option | How | Trade-off |
| --- | --- | --- |
| **A. One pull request per change, merge commits only** (chosen) | Where changes go: pull requests (not batched). In the repo's GitHub settings, allow **merge commits only**; the app then merges every change with a merge commit (`docs/forge.md`: it uses squash, then rebase, then merge commit, whichever the repo allows) | Upstream syncs keep their link to Kun's releases. Every change, including the captain's own, merges as its own pull request instead of in batches. Each pull request runs `ci.yml` (it also runs on pull requests); the batch-only checks do not run |
| **B. Batches for own work, sync outside the batch** | Keep batches; the daily sync merges each release into `main` with a real merge commit by another path (for example a scheduled GitHub workflow on the Oracle server, with conflicts sent back to Infinitary as a task) | Keeps Kun's batching for own work, but the sync leaves Infinitary's normal merge path and needs extra setup |

Do not turn on Batched pull requests for Encephalon.

### Merging on its own

**Decided (2026-12-09):** each daily Kun sync task merges on its own.
**Decided (2026-12-21):** passing changes merge on their own: the project's autonomy is on, so each of the captain's own changes merges as it passes, with no card.
Upstream syncs still wait for the captain when the landing check does not pass (04), and a card asking to let a release past a tripped gate rule always waits for the captain's own click.
**Decided (2026-12-17):** it does so only when the release passed the upstream gate (04).

Merging is one setting for the whole project, but each Infinitary task has its own Merging setting that overrides the project's.
So a clean Kun sync that passed the gate lands with no tap, and so does each of the captain's own changes that passes its checks.

Set up:

1. Infinitary, Settings → Projects → Encephalon: the project's autonomy is on.
2. Save one standing direction for the project, in the captain's words, for example: "In Encephalon, the daily Kun sync task merges on its own when its merge is clean and checks pass.
   If the worker resolved a conflict, it asks me first."
3. The first mate then files each sync task with its own Merging set to merge on its own.
4. The trial sync (10, first actions, step 6) must show that task's Info tab reading "Merges on its own" beside "This task".

If the first mate does not apply the direction, the sync task asks first; nothing lands without the captain by mistake.
A sync that needed a hand on a merge, the owner's label or a review its two makers did not pass declares asks first on its merge card, from `gate.mjs land`'s answer at its final commit (04, "Whether a sync merges on its own").
Once declared, the app holds the merge for the captain's click whatever the task's Merging says.
One soft spot: the declaring is still the worker's step, and the host merges a card shown without it.

### Where tasks live

**Decided:** Infinitary's own task record and task board, Kun's way.
Every ask becomes a task holding the captain's words, the plan, reports, cards and choices.
No Linear.

### AI accounts

**Decided:** everything runs on the captain's **Claude subscription**, the same account on every machine.

- A Claude subscription works only through Claude Code, and each work computer uses its own sign-ins.
- [ ] Install Claude Code and sign in to the captain's account on every machine that runs work: Mac Mini, Oracle server, gaming desktop, PS5.
- The usage allowance is shared, so several machines working at once use it up faster.

### Platforms

**Decided:** Encephalon targets **Mac, Windows and Linux** only.
The iPhone and Android apps are **parked**.

- The `ios/` and `android/` folders stay in the repo untouched, so upstream merges stay clean.
  Some of Kun's checks regenerate files they use; let them.
- Nothing is built or shipped for phones until this is reopened.
- The Android journeys uninstall the app and its data from the device they run on, and the app still has the official Infinitary package `com.getinfinitary.app`.
  So `scripts/android-journeys.ts` runs only on one emulator, which `scripts/encephalon/android-emulator.ts` checks before any adb or Gradle call writes to a device.
  Off GitHub's hosted runners it also refuses while the app keeps the official package or the official Firebase push project in `android/app/src/main/res/values/firebase.xml`: Android builds outside that CI wait until both are Encephalon's own.

### Rules adopted unchanged

Kun's `AGENTS.md`, `CLAUDE.md`, `docs/`, `primitives/README.md`, checks, testing rules, translation rules and delivery workflow.
The design skill is the one rule set that will be replaced, at the design stage (09).
