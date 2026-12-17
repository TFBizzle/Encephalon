# Encephalon planning · Builds, checks, machines, signing and releases

Part of the Encephalon planning docs (4 files, in `docs/encephalon/`).
Start with 1-overview.md.

Sections are numbered §01 to §12; a reference such as "see 03" or "(11, A)" means that section. §01 in 1-overview.md; §02 in 1-overview.md; §03 in 2-fork-and-workflow.md; §04 in 2-fork-and-workflow.md; §05 in 3-infrastructure.md; §06 in 3-infrastructure.md; §07 in 3-infrastructure.md; §08 in 4-conversion-and-interface.md; §09 in 4-conversion-and-interface.md; §10 in 1-overview.md; §11 in 4-conversion-and-interface.md; §12 in 2-fork-and-workflow.md.

## §05 · Builds and checks

Status: **Decided** · Last updated: 2026-12-09

### Checks

**Decided:** checks run on Encephalon's own machines, done by Infinitary's workers before every push, exactly as Kun's workflow does.
The command is `pnpm check:changed` after the final change and before every push, per Kun's `AGENTS.md`.
They run on whichever computer the task runs on (see 06).

### Builds

**Decided:** each installer is built on its own system.

| Installer | Built on | Notes |
| --- | --- | --- |
| Mac (Apple chips and Intel) | Mac Mini | Only a Mac can sign and notarize. Needs the Go toolchain to build the bundled Tailscale helper. |
| Windows (x64) | Gaming desktop | |
| Linux ARM64 | Oracle server | Once it runs Ubuntu 24.04 (see 06) |
| Linux x64 | PS5 (Linux) | |

On request, `linux-packages.yml` and `windows.yml` also build the Linux packages (x64 and ARM64) and the Windows installer on GitHub's hosted machines, to keep on the run and install by hand.

**Decided:** early on, build only the Mac version.
Build Windows and Linux only when testing on them, or nearer a release.

Never package with Kun's release configuration (`electron-builder.yml` release signing) until it points at the captain's own signing identity (see 07).
Kun's `AGENTS.md` already forbids packaging with the release config.

Every Windows, Linux and release build sets `ENCEPHALON_WORDS=1`, which makes the app say Encephalon on screen (step 3).
`package:mac` and `dist:mac` set it, and so do the build steps of `linux-packages.yml` and `windows.yml`; `release.yml`'s Mac build does not yet, and must before its output is shared.
The journeys' `pnpm build` leaves it off, so Kun's tests check Kun's words.

### GitHub workflows

Kun's repository has 45 workflow files (upstream `main`, 2026-12-09), not about 50.
Encephalon's copy, from `v0.8.16`, has 42; `android.yml`, `android-cache.yml` and `android-release.yml` arrive with the next stable sync.
GitHub Actions stays off in the private repo until the runners are set up (see 03).

**Decided (12):** merge path A, one pull request per change with merge commits only.
So the batch workflows stay off.

| Phase | Workflows | Why |
| --- | --- | --- |
| Now | `ci.yml` | Starts itself on each push of a task branch (`inf/**`) and on each pull request. Every job is Linux and follows `LINUX_RUNNER`. |
| Now, on request | `journeys.yml`, which calls `source-journeys.yml` | Kun's testing rules have a task request the journeys its change reaches ("What a task branch requests"). From Kun's next stable, `ci.yml`'s last job holds the change red until that request passes. |
| Now, on request (rare) | `replay.yml` | Requested only when a change touches the replay harness's triggers. |
| Later, with release work | `main.yml`, `alpha-wait.yml`, `release.yml`, `verify.yml`, `linux-startup.yml`, `windows.yml`, `mac-installer.yml`, `mac-update.yml`, `linux-packages.yml` | `main.yml` checks every push to `main` and then starts Kun's alpha cut, so it stays off until releases are adapted (07). `linux-packages.yml` is also requested once by the conversion change that renames the Linux package (11, A3 and A9), since Kun's rules ask for it when `electron-builder.yml`, `electron-builder.linux.yml` or `packaging/linux/` change. |
| Never: batches (path A) | `batch-pull-request.yml`, `batch-checks.yml`, `unplaced-jobs.yml`, `test-times.yml` | Used only with batched pull requests. |
| Never: phones and App Store | `phone.yml`, `ios-release.yml`, `app-store.yml`, `app-store-preflight.yml`, `app-store-watch.yml`, `android.yml`, `android-cache.yml`, `android-release.yml` | Phones are parked (12). |
| Never: outside contributors and issue intake | `contributors.yml`, `contributor-agreement.yml`, `contributor-stop.yml`, `careful-review-check.yml`, `check-file-flag.yml`, `failed-checks.yml`, `triage-mark.yml`, `feedback-labels.yml`, `waiting-on-author.yml` | Encephalon takes no outside pull requests. Revisit `feedback-labels.yml` only if `/feedback` keeps filing into the private repo (11, C1). |
| Never: Kun's site, Homebrew, announcements | `docs-site.yml`, `docs-site-publish.yml`, `republish-casks.yml`, `release-announce.yml` | Kun's public services. `docs-site.yml` would also start on every Encephalon branch that edits the design skill's tokens. |
| Never: Kun's housekeeping and probes | `agent-memory.yml`, `prompt-budget.yml`, `size-warning.yml`, `mac-placement-probe.yml`, `mac-placement-probe-leg.yml`, `windows-feasibility.yml`, `wsl.yml` | After-merge warnings that feed Kun's own automation rules, and one-off investigations. `ci.yml` already refuses a change that grows a file past the size warning line. |

**Switching on.**
Turning Actions on enables every workflow at once, including scheduled ones (`app-store-watch.yml` every 4 hours, `test-times.yml` and `waiting-on-author.yml` daily, `android-cache.yml` weekly).
Disable each Later and Never workflow by name first (`gh workflow disable <file>`), which edits no file.
A workflow file that arrives with an upstream sync starts enabled, so each sync's card lists any new file under `.github/workflows/`.

#### Pointing them at your own machines

Repository variables move `ci.yml` and the Linux journeys without file edits.
Several other jobs ignore them.

| Job | Where it runs | What moves it |
| --- | --- | --- |
| `ci.yml`, every job | `LINUX_RUNNER`, else GitHub's `ubuntu-24.04` | `LINUX_RUNNER` (or `LINUX_QUEUES` kinds `typecheck`, `light_gate`, `ci`) |
| `journeys.yml`, Linux parts | `LINUX_RUNNER` | Its chooser also asks for a runner labelled `<LINUX_RUNNER>-gate`, or the `gate` kind in `LINUX_QUEUES` |
| `journeys.yml`, Mac round (each edited journey file, and the tests tagged as needing a Mac) | At `v0.8.16`, `MAC_RUNNER`. From Kun's next stable, GitHub's `macos-15` | From Kun's next stable, only the request's `mac_runner` input, or a part holding one of five named journeys (`PROJECT_MAC_JOURNEYS` in `tests/e2e/lanes.ts`), which takes `MAC_RUNNER` |
| `linux-startup.yml` | Always GitHub's `ubuntu-24.04` (needs systemd and Docker) | Nothing |
| Batch checks | In Kun's batch of 2026-12-09, 64 of the 68 jobs that ran used GitHub's machines, 18 of them Macs | Nothing: `hosted: true` and `macos-15` are written into `batch-checks.yml` |
| `windows.yml`, fresh Windows 11 check | `WINDOWS_CLEAN_RUNNER`, else Kun's `shell-pc-win11` labels, which no Encephalon runner serves | `WINDOWS_CLEAN_RUNNER` |
| Release Mac jobs (`release.yml`, `mac-installer.yml`, `mac-update.yml`) | `MAC_QUEUES` kinds `build`, `light`, `sign`, else Kun's `mini-mac-virtual` label | `MAC_QUEUES`, `REAL_MAC_RUNNER` |
| `linux-packages.yml`, ARM64 legs | Always GitHub's `ubuntu-24.04-arm` | Nothing; its Ubuntu 26.04 leg asks for `<LINUX_RUNNER>-2604` |

- A job whose label no runner serves waits in GitHub's queue; it never falls back to GitHub's machines.
- On path A, a task branch with an open pull request runs `ci.yml` twice per push, once for the push and once for the pull request, so the Linux runner takes about twice the jobs.
- Kun's Linux jobs assume a fresh machine per job: they install packages with `sudo`, install Chromium's sandbox helper as root, and wipe the workspace.
  Run each self-hosted Linux runner as a throwaway container or virtual machine per job, never on the work computer's own system.
- A few small jobs always use GitHub's hosted Ubuntu.
  Self-hosted runners are free on private repositories; GitHub postponed its planned charge for them.

**Decided (SCR-130):** Linux runner TFB-PS5_Linux now, Oracle server later once it runs Ubuntu 24.04; Mac Mini and gaming desktop once Mac and Windows checks are switched on.

| Runner | Machine | Note |
| --- | --- | --- |
| Linux | PS5 (x64) now; Oracle server (ARM64) later | Confirmed 2026-12-09: Kun's Linux check jobs run on ARM64 Ubuntu 24.04. Six SSH journeys need an SSH server inside the runner's container. `linux-startup.yml` and the ARM64 package legs stay on GitHub's machines |
| Mac | Mac Mini | Also the home; runner jobs share its time |
| Windows | Gaming desktop | Needs `WINDOWS_CLEAN_RUNNER` for the fresh Windows 11 check |

#### Open tasks

- [x] Confirm Kun's Linux check jobs run on ARM64 (SCR-133: yes).
- [x] Sort the remaining workflows (SCR-133: table above).
- [ ] Decide where the journeys Mac round runs once journey requests start: the Mac Mini through the request's `mac_runner`, GitHub's hosted Mac (billed minutes on a private repo), or no Mac round, which departs from Kun's testing rules.


## §06 · Development and test machines

Status: **Decided**, except the Oracle server's operating system · Last updated: 2026-12-09

### Layout

| Machine | Role in Encephalon | Connection |
| --- | --- | --- |
| Mac Mini | **Home.** Runs the official Infinitary, which builds Encephalon (12); main development, Mac builds and signing; Mac runner (05), once Mac checks are switched on. Always on. | Local |
| Oracle server (24 GB, ARM) | **Work computer.** Runs the daily upstream sync tasks. Linux self-hosted runner for checks later, once it runs Ubuntu 24.04 (05). Builds Linux ARM64. | Tailscale (built into Infinitary), on both the server and the Mac |
| Gaming desktop (Windows 11) | **Work computer.** Windows tasks, Windows builds and tests; Windows runner (05), once Windows checks are switched on. | Home network |
| Gaming laptop (Windows 11) | **View of the Mac**, plus a second Windows machine for testing fresh installs. | Home network |
| PS5 (Linux) | **Linux x64** test and build machine; the Linux self-hosted runner for checks now (05). | Home network, no Tailscale needed |

### Facts this layout relies on (checked in the code)

- One computer runs the real first mate.
  Every other device is a view of it or runs work for it.
  Anything done on a view happens on the home.
- A Windows PC can run work for a Mac home.
  A PC that joined earlier only as a view must **join again with a new link** to run work.
- Infinitary runs on Linux x64 and ARM64.
  A Linux work computer needs no screen; it draws on its own virtual display (Xvfb), which the Linux package installs.
- A Mac or Linux computer can be added by its SSH address from Devices.
- On Ubuntu 24.04 or 26.04 the app installs as a proper package.
  On other Linux systems it falls back to an AppImage, which refuses to run (`sandbox-off`) where the system blocks its security sandbox.
  This is the likely reason the earlier install on the Oracle server failed.
- The home only listens on private addresses.
  A cloud server cannot reach the Mac at home without Tailscale.

### Oracle server

**Open:** which Linux the server runs today.

**Plan:** move it to Canonical Ubuntu 24.04 (regular image, not Minimal, ARM64).

Before changing anything:

- [ ] Check the account's current Always Free limits page.
  One source says Oracle's allowance for new Ampere A1 instances is now 2 OCPUs and 12 GB, half of older guides.
  A new instance might not get 24 GB free.
- [ ] Prefer reinstalling the boot volume on the existing instance over creating a new one, to keep its current size.
- [ ] Then install the Infinitary ARM64 package, turn on Tailscale on the server and on the Mac, and add the server from Devices.

### Setup checklist

- [ ] Mac Mini: official Infinitary as home (12); Encephalon run from source on its own data folder until renamed
- [ ] Every machine that runs work: Claude Code installed and signed in to the captain's Claude account (12)
- [ ] Oracle server: Ubuntu 24.04, Tailscale on, joined as a work computer, GitHub runner installed later (05)
- [ ] Gaming desktop: joined with a new link as a work computer
- [ ] Gaming laptop: joined as a view
- [ ] PS5: joined as a work computer for Linux x64 builds and tests, GitHub runner installed (05)


## §07 · Signing and releases

Status: **Decided for the private phase**; revisit before any release · Last updated: 2026-12-17

### Mac signing

**Decided:** use the captain's existing Apple Developer account to sign and notarize Encephalon's Mac builds, so it installs without warnings and can update itself.
The same account will cover the iPhone app later.

Setup:

- [ ] Create a **Developer ID Application** certificate in the Apple Developer account and install it on the Mac Mini.
- [ ] Set Encephalon's own bundle ID, `com.tfbizzle.encephalon` (decided, 11 A1; see 03).
- [ ] Replace Kun's team in `packaging/release-identity.json` (`teamId`, `acceptedTeamIds`, `signer`, `bundleId`) with the captain's.
  The in-app updater only accepts updates signed by the teams listed there.
- [ ] For local development, Kun's local signing setup (`docs/local-code-signing.md`) covers `pnpm dev` and `pnpm package:mac`.
  Keychain access needs the captain's consent on a card before a worker uses it.

#### The release keychain

**Decided (2026-12-17):** the Developer ID key and the notarization credentials live in one keychain of their own on the Mac Mini, `~/.encephalon/release-signing/encephalon-release.keychain-db`.
It is locked and off the user keychain search list except while a release signs.
The login keychain holds no signing key: it is open whenever the captain is signed in, and with codesign allowed on a key there, any program running as the captain could sign as Encephalon without a question.

`scripts/encephalon-release-mac.mjs` is the one way to use that keychain (`scripts/encephalon-release-keychain.mjs` holds its rules, `tests/encephalon-release-keychain.test.ts` checks them):

| Command | What it does |
| --- | --- |
| `setup` | `create-keychain`, then `store-notary-profile`, in one run. |
| `create-keychain` | Makes the keychain under its password, set to lock on sleep and after an idle hour, and leaves it locked and off the search list. |
| `move-identity` | Moves the Developer ID identity out of the login keychain. macOS asks for the login password once, for the export. It refuses a keychain that holds any other identity, and deletes the key from the login keychain only after the release keychain has signed a file with it. |
| `import-identity <bundle.p12>` | Imports the identity from a PKCS#12 bundle instead, for a new certificate. Its password arrives in `ENCEPHALON_RELEASE_P12_PASSWORD`. |
| `store-notary-profile` | Saves the App Store Connect API key (`NOTARY_KEY_ID`, `NOTARY_ISSUER_ID`, `NOTARY_PRIVATE_KEY`) as the notarytool profile `encephalon-notary` inside the keychain. notarytool checks the key with Apple first. |
| `release <version> [--source <folder>] [--rehearse]` | Builds, then opens the keychain, packages and signs with `electron-builder.yml`, checks the signature and its team, notarizes through the profile, staples, closes the keychain and asks Gatekeeper. `--source` builds another checkout, such as a tag's fresh clone, with this checkout's steps. `--rehearse` packages unsigned into `dist-rehearsal` and opens no keychain. |
| `close` | Takes the keychain off the search list and locks it, after a run that was killed. |

The rules it keeps:

- **The password stays out of reach.**
  It arrives in `ENCEPHALON_RELEASE_KEYCHAIN_PASSWORD` and is taken out of the environment before any other program starts, so the build, which runs the project's and its packages' code, never holds it.
  It reaches `security` on standard input (`security -i`), never on a command line, which every program of the same user can read.
  With the variable unset, `release` lets `security` ask for the password on the terminal.
- **Open only to sign.**
  The build finishes first; the keychain is open for packaging, the signature check and notarization.
  However a run ends, the keychain comes off the search list and is locked, and a run never reports success when either step failed.
  A run killed outright leaves it to the idle lock; `close` puts it right at once.
- **Lookups stay inside it.**
  `CSC_KEYCHAIN` names the keychain to electron-builder, so its identity lookup never reads the captain's other certificates (`docs/local-code-signing.md`, "In a crewmate's working copy").
- **Notarization holds no key file.**
  notarytool reads the profile from the keychain (`--keychain-profile encephalon-notary --keychain <file>`), so a release sets no `APPLE_*` variable and writes no `.p8` file.
- **Search-list edits share the lock** of local signing (`scripts/local-codesign.mjs`), so a release beside a `pnpm dev` loses neither edit.

The password is kept in the app's Secrets on the Mac Mini as "Encephalon release keychain password", made there by `openssl rand -base64 32` so that nobody has seen it.
A release runs through `infinitary-secrets-axi inject`, which hands it to the script alone after the captain's approval:

```
infinitary-secrets-axi inject \
  --env '{"ENCEPHALON_RELEASE_KEYCHAIN_PASSWORD":"<its reference>"}' \
  --reason 'Sign and notarize Encephalon <version>' --id <a name for this run> \
  -- node scripts/encephalon-release-mac.mjs release <version> --source <a fresh clone of the tag>
```

The captain's approval of that run is what lets the key sign: one approval for one run, or a standing approval for an automatic release.
While the keychain is open, a program already running as the captain could still sign with it; the lock narrows that to the minutes a release takes and does not remove it.

Installing a build on the Mac Mini is a whole replacement, never a copy over the old app: move `~/Applications/Encephalon.app` to the Trash, then `ditto` the new `Encephalon.app` there.
Copying over an existing bundle keeps its old files, which the signature does not cover, and `codesign --verify --deep --strict` then fails with "a sealed resource is missing or invalid".

### Windows signing

**Decided:** unsigned while private.
Kun's Windows installer is not signed either, so Windows shows two warnings on install; click through them on the captain's own PCs.
Buy a Windows code-signing certificate before any release.

### Update feed

**Decided:** no automatic update feed while private.
The Mac Mini builds and signs each version, and it is installed by hand on the captain's machines.
Set up Encephalon's own feed before any release.

Still required now: `packaging/release-source.json` must not point at Kun's feed, or Kun's updater could replace Encephalon with Infinitary (see 11, B1).

Background: where Encephalon's installed copies get new versions from.
Today `packaging/release-source.json` points at Kun's repository and `downloads.getinfinitary.com`.
It must point at Encephalon's own feed before any installed copy checks for updates, or Kun's updater could replace Encephalon with Infinitary.

Questions for later, before a release:

- Where builds are published (GitHub Releases on the private repo, or another host).
- Whether Encephalon keeps alpha and stable channels like Kun's, or ships stable only.
- How the Mac Mini, Windows and Linux machines install new Encephalon builds while it is private.

### Kun's hosted services to replace or switch off

| Service | Used for | Decision |
| --- | --- | --- |
| `downloads.getinfinitary.com` | Update downloads | Point away from Kun now; Encephalon's own feed before a release |
| Usage stats host | Anonymous usage stats; set at build time, so source builds send nothing | Switch off, or own collector later |
| `push.getinfinitary.com` | Phone push notifications | Later, with the iPhone app |
| `diagnostics.getinfinitary.com` | Diagnostics | Switch off or replace |
| `docs.getinfinitary.com` | Help links | Open, see 11 B7 |
