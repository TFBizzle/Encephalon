# Encephalon planning · Overview, brief, licenses and checkpoint

Part of the Encephalon planning docs (4 files, in `docs/encephalon/`).
Start with 1-overview.md.

Sections are numbered §01 to §12; a reference such as "see 03" or "(11, A)" means that section. §01 in 1-overview.md; §02 in 1-overview.md; §03 in 2-fork-and-workflow.md; §04 in 2-fork-and-workflow.md; §05 in 3-infrastructure.md; §06 in 3-infrastructure.md; §07 in 3-infrastructure.md; §08 in 4-conversion-and-interface.md; §09 in 4-conversion-and-interface.md; §10 in 1-overview.md; §11 in 4-conversion-and-interface.md; §12 in 2-fork-and-workflow.md.

## §00 · Index

Status: living index · Last updated: 2026-12-09

Encephalon is a fork of Infinitary (Kun Chen's MIT-licensed first-mate app).
It keeps Infinitary's back end and behavior and replaces the visual layer with Max's own design.
These files record every decision made so far, so any agent or crewmate starting work on Encephalon has the full context.

### How agents should use these files

- Read this index first, then the file for the area you are working on.
- A section marked **Decided** is settled: follow it, do not reopen it without the captain.
- A section marked **Open** is not settled: do not act on it; raise a card instead.
- Kun's own rules (`AGENTS.md`, `docs/`, `primitives/README.md`, the design skill) still apply in full unless a file here says otherwise.
  Encephalon adopts them as they are (see 01).
- These files live in `docs/encephalon/` so they never collide with Kun's files during upstream merges.

### Files and sections

| File | Sections | Status |
| --- | --- | --- |
| 1-overview.md | §01 Project brief<br>§02 Upstream and licenses<br>§10 Checkpoint | Decided<br>Decided<br>Living |
| 2-fork-and-workflow.md | §03 Fork setup<br>§04 Update factory<br>§12 Ways of working | Decided<br>Decided<br>Decided |
| 3-infrastructure.md | §05 Builds and checks<br>§06 Development and test machines<br>§07 Signing and releases | Decided<br>Decided; Oracle OS to confirm<br>Decided; builds reach only the captain's own devices |
| 4-conversion-and-interface.md | §11 Conversion inventory: everything that still points at Kun or Infinitary<br>§08 Interface map: logic to keep, visuals to replace<br>§09 Design direction | Strategy decided; some items open<br>Reference<br>Open |
| .infinitary/rules/upstream-sync.* | The daily update rule, committed in the repo (04) | Committed; arrives turned off until the captain turns it on after the baseline |

### Glossary

- **Upstream**: Kun's repository, `infinitary-labs/infinitary-apps`.
  Pull only.
- **Home**: the computer that runs the first mate.
  For Encephalon: the Mac Mini.
- **Work computer**: a computer that runs tasks for the home.
- **Stable release**: a Kun release tagged `vX.Y.Z` and not marked prerelease.
  Alphas are tagged `vX.Y.Z-alpha.N`.

## §01 · Project brief

Status: **Decided** · Last updated: 2026-12-08

### What Encephalon is

A fork of Infinitary with a new look.
Infinitary's orchestration (the first mate, crew, tasks, cards, devices, sign-in, cross-platform support) stays exactly as it is.
Only the visuals, UI and UX change.

The name Encephalon is reused from an earlier, unrelated voice-layer project.
This is a fresh start; nothing carries over from that project.

### Goals

1. Keep Infinitary's back end, logic and features unchanged.
2. Replace the visual layer drastically: the avatar and its orbiting crew rings, the layout, where menus and buttons sit, the setup and sign-in screens, how cards look.
3. Keep receiving Kun's updates automatically with as little manual work as possible.
4. Keep everything as automatic and as simple for the captain as possible.

### Scope

| In scope | Out of scope |
| --- | --- |
| Design tokens, stylesheets, visual components | Changing the core orchestration (`src/core/`) |
| A new avatar and crew orbit that respond to the same signals | Changing what the first mate does or how cards are structured |
| New window layout, menus, setup and settings screens | New features that upstream does not have |
| Renaming the app's identity to Encephalon (11) | Commercial plans (deliberately not discussed yet) |
| Mac, Windows and Linux | |
| | iPhone and Android apps (parked, 12) |

The card system stays.
Cards keep their structure; only how they are presented changes.

### Principles

- **Adopt Kun's way of working as-is (12).**
  His `AGENTS.md`, checks, testing rules, delivery workflow and repo rules are kept unchanged.
  His approach matches the captain's, and every untouched file is one less merge conflict.
- **Build beside, do not edit.**
  New visuals go in new files.
  Kun's originals stay in the tree, unused, so upstream changes merge cleanly (see 08).
- **Change only what points at Kun's accounts.**
  Signing, update feed, usage stats, push relay, iPhone app ID and the user-facing name.
- **Public source, no release yet.**
  The repository is public, so nothing secret or personal goes into a commit, a pull request, an issue or these docs.
  Builds stay on the captain's own computers until the captain decides to release.
- **Decisions live in the repo.**
  Automation rules and these docs are committed, versioned and readable.

### Delivery order

1. Fork setup (03)
2. Update factory (04)
3. Builds and checks (05)
4. Development and test machines (06)
5. Signing and releases (07)
6. Conversion: make the fork Encephalon's own (11)
7. Design direction (09), then the redesign itself in the order given in 08


## §02 · Upstream and licenses

Status: **Decided** · Last updated: 2026-12-08 · Not legal advice: check the actual `LICENSE` and `NOTICE` files before any public release.

### Upstream

- Repository: `infinitary-labs/infinitary-apps` (Infinitary, by Kun Chen).
- License: MIT for Infinitary's own code and docs.
- Firstmate (`kunchenguid/firstmate`) is Kun's earlier, script-based version of the same idea.
  Encephalon does not use it.

### What MIT requires

- Keep Kun's `LICENSE` file and copyright notice in every copy shared with anyone.
- Add Encephalon's own copyright line beside his; do not remove his.
- MIT covers code, not the name or branding: the app must not be called Infinitary (see 03).
- Kun's Contributor License Agreement applies only to changes sent back to his project.
  Encephalon sends nothing back.

### Bundled parts with their own licenses

Keep their license texts in any shipped build.
The repo's `NOTICE` file and `licenses/` folder already carry them.

| Part | License | Duty |
| --- | --- | --- |
| Bundled Git (from dugite-native) | GPL v2 | Run as a separate program, so it does not affect Encephalon's code. Include the GPL notice and point to Git's source. |
| Tailscale helper, with wireguard-go, gVisor, Go runtime | BSD 3-Clause, MIT, Apache 2.0, BSD | Texts in `tailscale-helper/THIRD_PARTY_LICENSES.txt` |
| PDF.js | Apache 2.0 | Keep its license file and notices |
| Electron and Chromium | Various | electron-builder bundles their license files |
| JetBrains Mono, Space Grotesk fonts | SIL Open Font License 1.1 | Notice travels with the fonts; fonts not sold alone |
| Color themes (Rosé Pine, Catppuccin, One Dark Pro, One Light, Dracula, Night Owl, Tokyo Night) | MIT | Keep copyright lines (already in `NOTICE`) |
| npm packages: Pi, React, Electron, zod, zustand, better-sqlite3, ws, dugite, koffi, onnxruntime, htmlparser2, typebox, MCP SDK, electron-updater, qrcode-generator | MIT | Keep notices |
| npm packages: Anthropic API SDK, AWS credential packages, MCP client, Hugging Face transformers | Apache 2.0 | Keep license and NOTICE files; mark changed files |
| iPhone app: swift-crypto, swift-asn1, swift-certificates, libtailscale | Apache 2.0 and others | Notices in `ios/Infinitary/InfinitaryApp/Notices/` |
| Android app: AndroidX, Compose | Apache 2.0 | Keep notices |

None of these forces Encephalon's own changes to be open-sourced.

### The one non-open-source dependency

`@anthropic-ai/claude-agent-sdk` is governed by Anthropic's Commercial Terms of Service, not an open-source license.
Anthropic also does not allow third-party products to offer claude.ai subscription login without approval.
This does not matter while Encephalon is only for personal use.
It must be reviewed before Encephalon is ever offered to other people.

### To do before any release

- [ ] Run `npx license-checker --production` after `pnpm install` to list all indirect packages.
- [ ] Review the Claude Agent SDK terms and the subscription-login restriction.


## §10 · Checkpoint

Last updated: 2026-12-09, after the morning sessions, two verification rounds, decisions 1 to 3 (merge path, merge permission, runner machines), the afternoon scouts, the conversion decisions (11), backups and how the conversion runs

### Where planning stands

| # | Section | Status | File |
| --- | --- | --- | --- |
| 1 | Fork setup | Decided | 03 |
| 2 | Update factory | Decided | 04 |
| 3 | Builds and checks | Decided | 05 |
| 4 | Development and test machines | Decided; Oracle OS to confirm | 06 |
| 5 | Signing and releases | Decided; builds reach only the captain's own devices | 07 |
| 6 | Conversion: make the fork Encephalon's own | Strategy and run decided; three items open | 11 |
| 7 | Ways of working | Decided | 12 |
| 8 | Design direction | Not started, deliberately after conversion | 09 |

### Decided

**Fork (03)**
- Name **Encephalon**, a fresh start reusing the name.
- A public copy of Infinitary, Kun's repo as a pull-only `upstream`; `main` plus Infinitary's own task branches (each sync too; no fixed sync branch, corrected in round two).
- Keep Kun's `LICENSE` and `NOTICE`; add Encephalon's copyright line.

**Update factory (04)**
- Only Kun's **stable** releases, merged by exact tag.
- A **daily rule committed in the repo** (`.infinitary/rules/`).
- The worker resolves conflicts itself and brings a card for approval.
- Clean green syncs land on their own, always as a merge commit: merge path A and the sync task's own Merging setting (12).

**Builds and checks (05)**
- Workers run `pnpm check:changed` on the captain's machines before every push.
- Builds: Mac on the Mac Mini, Windows on the gaming desktop, Linux ARM64 on the Oracle server, Linux x64 on the PS5.
  Mac only at first.
- GitHub: `ci.yml` and requested `journeys.yml` runs now (merge path A), on GitHub's hosted machines, free on a public repository; release workflows later; batch, phone, contributor and Kun-service workflows never (05).
- No self-hosted runners: the repository is public, and a pull request from outside could run its own code on one (05).

**Machines (06)**
- Mac Mini home, always on.
- Oracle server: work computer over Tailscale, after moving to Ubuntu 24.04.
- Gaming desktop: Windows work computer.
- Gaming laptop: a view of the Mac and a fresh-install tester.
- PS5: Linux x64.

**Backups (decided 2026-12-09)**
- Before the conversion touches anything, the crew snapshots Infinitary's record on the Mac Mini into a dated folder outside Infinitary's folder: now, right before conversion step 1's check beside Infinitary, and before the baseline.
  Caches, spare working copies and builds for other computers stay out; the two databases are copied with SQLite's own backup.
  `scripts/encephalon/backup-now.sh` takes it and writes a manifest, checksums and restore steps beside the copy.
  The snapshot stays on the Mac Mini.
- A snapshot holds Infinitary's sign-ins and its home key, so it is written only inside an encrypted disk image, `~/Encephalon-backups.sparsebundle` (AES-256).
  The script asks for the image's passphrase on the terminal, opens the image for the run and closes it when the run ends; it refuses to run while no image exists.
  Only the captain holds the passphrase: it is never saved, the keychain included, so the captain runs the script in their own terminal, and a lost passphrase loses the snapshots.
  `backup-now.sh --seal` creates the image and moves the snapshot folders of a plain folder into it, deleting each plain copy only after its copy in the image compares equal.
- To restore: quit Infinitary fully, open the image with `hdiutil attach`, move Infinitary's folder aside, copy the snapshot back, close the image, then open Infinitary.
- Ongoing: a live copy on the gaming desktop, ready to take over.
  The captain turns it on in Settings → Devices → the gaming desktop → Keep a copy here.
  It follows each change within seconds, so only a snapshot guards against a mistake.

**Signing and releases (07)**
- Mac signing with the captain's existing Apple Developer account.
- An update feed of Encephalon's own on the Mac mini, private to the captain's Tailscale network, for Linux, Mac and Windows; 0.1.31 is installed by hand and Check for updates finds 0.1.32 on.
- Windows installer unsigned until a release.

**Ways of working (12)**
- Work exactly Kun's way: his rules and checks unchanged.
  Batched pull requests were chosen, then replaced by merge path A (decision 1): one pull request per change, merge commits only.
- Merge permission (decision 2): "Ask before merging" stays on; each daily Kun sync task merges on its own through its own Merging setting.
- Build Encephalon with the official Infinitary first; switch later.
- Tasks live in Infinitary's own task record.
  No Linear.
- Everything runs on the captain's Claude subscription, with Claude Code signed in on every work machine.
- Mac, Windows and Linux only; phone apps parked.

**Conversion (11)**
- Rename the surface (names, IDs, data folders, addresses, on-screen words); leave the internal plumbing.
- On-screen words: build-time substitution, leaving Kun's message files untouched.
- Prompts and runbooks keep Kun's text; models learn the on-screen name from one naming line added to the prompt (11, D).
- Bundle ID `com.tfbizzle.encephalon` (11, A1).
- Pairing link `encephalon://join?` (11, A10); own version numbers from 0.1.0, tagged `encephalon-vX.Y.Z` (11, G); company name TFBizzle (11, D4); source kept in builds until one leaves the captain's computers (11, C5).
- Run as a series in §11's order, one step at a time, each its own task, pull request and merge card (11, order of work).
- Conversion comes before any design work.

### Found in today's verification rounds

- **Batches break upstream syncs (most important):** a batch rewrites each change as one new commit, so a sync would lose its link to Kun's release and later syncs would conflict more and more.
  Resolved by merge path A, one pull request per change with merge commits only (12).
- **The sync must use the task's own branch,** not a fixed `upstream-sync` branch, and must add the read-only `upstream` remote itself in Infinitary's copy of the repo.
  Rule and docs corrected.

- **Merge-permission conflict:** "Ask before merging" is one switch for the whole project, so letting Kun's clean releases land on their own also lets every green change of the captain's land without a click.
  Resolved by decision 2: each task has its own Merging setting that overrides the project's, so the sync task merges on its own while the project asks first (12).
- **Kun's batches rely on GitHub checks:** Under merge path A only `ci.yml` and requested `journeys.yml` runs happen, all on Linux except a Mac round for each edited journey file and for tests tagged as needing a Mac.
  A batch would have run most of its jobs on GitHub's own machines whatever the variables say: 64 of 68 in Kun's batch of 2026-12-09, 18 of them Macs.
- **Runner choice needs no file edits:** Encephalon sets no runner variable, so its checks run on GitHub's machines (05).
  Kun's workflows read `LINUX_RUNNER`, `MAC_RUNNER` and `WINDOWS_RUNNER` (and their queue variables) from repository settings, except `linux-startup.yml`, the batch, most of the journeys Mac round from Kun's next stable, and the ARM64 package legs.
  An unset variable falls back to GitHub's hosted machines, free on a public repository, except 8 jobs in Kun's Mac installer, Mac update, Windows, release, phone and iPhone release workflows.
  Those fall back to Kun's own runner labels and wait in the queue.
- **File 06 said to install Encephalon as home.**
  Corrected: the official Infinitary is home for now.
- **File 03 named a non-existent builder file.**
  Corrected to `electron-builder.win.yml`.
- **Earlier corrections still stand:** ARM64 Linux is supported; repo rules are time-only; never add a new identity spelling; the updater trusts only the teams in `release-identity.json`; the release-target file also routes feedback; builds ship their own source; the Android app is barely started; a Windows PC joined as a view must rejoin to run work.

### To decide next

1. Conversion items (11): feedback destination, Kun's docs links, Encephalon's own GitHub sign-in app.

Then: design direction (09).

### Facts to confirm

- [ ] Which Linux the Oracle server runs, and the account's current Always Free limits before rebuilding (06)
- [x] Whether Kun's Linux check jobs run on ARM64 (05).
  Yes (SCR-133): typecheck, `pnpm check`, the Tailscale helper tests and 1,928 unit tests pass as ARM64; Kun's alpha installs and builds on ARM64 Ubuntu 24.04.
- [x] That build-time word substitution works safely (11, D).
  Yes, with one exemption: Kun's update-check line is reworded so the swap never makes a company name of it.
  The Settings command heading and switch say Encephalon.
  Settings draws no update-check line while there is no update feed, and one naming the feed's host once there is (11, D4); Encephalon's builds name the feed on the Mac mini (07).
  `tests/product-name.test.ts` holds it.

### First actions once planning is done

1. The repo is created; disable Actions, copy main at v0.8.16 and all tags, add a pull-only upstream (03).
2. Commit these docs to `docs/encephalon/`, without `repo-files/`.
3. In the official Infinitary: add Encephalon as a project and set the merge path and merge permission (12).
4. Conversion step 1: identity, data folders, release target and signing team in one change; snapshot the Mac Mini's records, then verify on the Mac Mini beside Infinitary (11).
5. Switch off what reports to or promotes Kun, then the build-time word substitution.
6. Baseline, after a fresh snapshot: all checks pass, the app runs, machines connect, one trial upstream sync succeeds.
7. Rebuild the Oracle server on Ubuntu 24.04, join it over Tailscale, sign in Claude Code on every work machine, then switch on the core workflows, with no runner variable set (05).
