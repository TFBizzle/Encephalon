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
GitHub Actions is on, with each workflow Encephalon does not use disabled by name ("Switching on" below).

**Decided (12):** merge path A, one pull request per change with merge commits only.
So the batch workflows stay off.

| Phase | Workflows | Why |
| --- | --- | --- |
| Now | `ci.yml` | Starts itself on each push of a task branch (`inf/**`) and on each pull request. Every job is Linux. |
| Now, on request | `journeys.yml`, which calls `source-journeys.yml` | Kun's testing rules have a task request the journeys its change reaches ("What a task branch requests"). From Kun's next stable, `ci.yml`'s last job holds the change red until that request passes. |
| Now, on request (rare) | `replay.yml` | Requested only when a change touches the replay harness's triggers. |
| Later, with release work | `main.yml`, `alpha-wait.yml`, `release.yml`, `verify.yml`, `linux-startup.yml`, `windows.yml`, `mac-installer.yml`, `mac-update.yml`, `linux-packages.yml` | `main.yml` checks every push to `main` and then starts Kun's alpha cut, so it stays off until releases are adapted (07). `linux-packages.yml` is also requested once by the conversion change that renames the Linux package (11, A3 and A9), since Kun's rules ask for it when `electron-builder.yml`, `electron-builder.linux.yml` or `packaging/linux/` change. |
| Never: batches (path A) | `batch-pull-request.yml`, `batch-checks.yml`, `unplaced-jobs.yml`, `test-times.yml` | Used only with batched pull requests. |
| Never: phones and App Store | `phone.yml`, `ios-release.yml`, `app-store.yml`, `app-store-preflight.yml`, `app-store-watch.yml`, `android.yml`, `android-cache.yml`, `android-release.yml` | Phones are parked (12). |
| Never: outside contributors and issue intake | `contributors.yml`, `contributor-agreement.yml`, `contributor-stop.yml`, `careful-review-check.yml`, `check-file-flag.yml`, `failed-checks.yml`, `triage-mark.yml`, `feedback-labels.yml`, `waiting-on-author.yml` | Encephalon takes no outside pull requests. Revisit `feedback-labels.yml` only if `/feedback` keeps filing into Encephalon's repo (11, C1). |
| Never: Kun's site, Homebrew, announcements | `docs-site.yml`, `docs-site-publish.yml`, `republish-casks.yml`, `release-announce.yml` | Kun's public services. `docs-site.yml` would also start on every Encephalon branch that edits the design skill's tokens. |
| Never: Kun's housekeeping and probes | `agent-memory.yml`, `prompt-budget.yml`, `size-warning.yml`, `mac-placement-probe.yml`, `mac-placement-probe-leg.yml`, `windows-feasibility.yml`, `wsl.yml` | After-merge warnings that feed Kun's own automation rules, and one-off investigations. `ci.yml` already refuses a change that grows a file past the size warning line. |

**Switching on.**
Turning Actions on enables every workflow at once, including scheduled ones (`app-store-watch.yml` every 4 hours, `test-times.yml` and `waiting-on-author.yml` daily, `android-cache.yml` weekly).
Disable each Later and Never workflow by name first (`gh workflow disable <file>`), which edits no file.
A workflow file that arrives with an upstream sync starts enabled, so each sync's card lists any new file under `.github/workflows/`.

#### Which machines run them

**Decided:** every check runs on GitHub's hosted machines, which are free on a public repository.
Encephalon has no self-hosted runner, and one must never be added to this repository.
The repository is public, and a pull request from outside brings its own copy of the workflow files, so it can choose a self-hosted runner's label and run its own code on that computer.
GitHub holds the workflow runs of every outside contributor's pull request until the captain approves them, but one approval given by mistake would be enough.

| Job | Where it runs |
| --- | --- |
| `ci.yml`, every job | `ubuntu-24.04` |
| `journeys.yml`, Linux parts | `ubuntu-24.04` |
| `journeys.yml`, Mac round (each edited journey file, and the tests tagged as needing a Mac) | `macos-15` |
| `linux-packages.yml` | `ubuntu-24.04` and `ubuntu-26.04`; its ARM64 legs `ubuntu-24.04-arm` |

- The runner variables Kun's workflows read (`LINUX_RUNNER`, `LINUX_QUEUES`, `MAC_RUNNER`, `MAC_QUEUES`, `REAL_MAC_RUNNER`, `WINDOWS_RUNNER`, `WINDOWS_CLEAN_RUNNER`) stay unset in the repository's settings.
  Unset, each job in the table takes GitHub's machine.
- A few of Kun's release and Windows jobs name his own runner labels when their variable is unset.
  No runner serves those labels here, so such a job waits in GitHub's queue and never falls back to GitHub's machines: the release Mac jobs (`mini-mac-virtual`) and the fresh Windows 11 check (`shell-pc-win11`).
- On path A, a task branch with an open pull request runs `ci.yml` twice per push, once for the push and once for the pull request.

#### Open tasks

- [x] Confirm Kun's Linux check jobs run on ARM64 (SCR-133: yes).
- [x] Sort the remaining workflows (SCR-133: table above).


## §06 · Development and test machines

Status: **Decided**, except the Oracle server's operating system · Last updated: 2026-12-09

### Layout

| Machine | Role in Encephalon | Connection |
| --- | --- | --- |
| Mac Mini | **Home.** Runs the official Infinitary, which builds Encephalon (12); main development, Mac builds and signing. Always on. | Local |
| Oracle server (24 GB, ARM) | **Work computer.** Runs the daily upstream sync tasks. Builds Linux ARM64. | Tailscale (built into Infinitary), on both the server and the Mac |
| Gaming desktop (Windows 11) | **Work computer.** Windows tasks, Windows builds and tests. | Home network |
| Gaming laptop (Windows 11) | **View of the Mac**, plus a second Windows machine for testing fresh installs. | Home network |
| PS5 (Linux) | **Linux x64** test and build machine. | Home network, no Tailscale needed |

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
- [ ] Oracle server: Ubuntu 24.04, Tailscale on, joined as a work computer
- [ ] Gaming desktop: joined with a new link as a work computer
- [ ] Gaming laptop: joined as a view
- [ ] PS5: joined as a work computer for Linux x64 builds and tests


## §07 · Signing and releases

Status: **Decided; builds reach only the captain's own devices**; revisit before any public release · Last updated: 2026-12-18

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
| `release <version> [--source <folder>] [--rehearse]` | Builds, then opens the keychain, packages and signs with `electron-builder.yml`, checks the signature and its team, notarizes through the profile, staples, closes the keychain and asks Gatekeeper. `--source` builds another checkout, such as a tag's fresh clone, with this checkout's steps. It installs nothing: the checkout it builds needs its packages installed (`pnpm install --frozen-lockfile`) and Go on the search path, for the bundled Tailscale helper. `--rehearse` packages unsigned into `dist-rehearsal` and opens no keychain. |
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
- **Notarization holds no key file.** notarytool reads the profile from the keychain (`--keychain-profile encephalon-notary --keychain <file>`), so a release sets no `APPLE_*` variable and writes no `.p8` file.
- **Search-list edits share the lock** of local signing (`scripts/local-codesign.mjs`), so a release beside a `pnpm dev` loses neither edit.

The password is kept in the app's Secrets on the Mac Mini as "Encephalon release keychain password", made there by `openssl rand -base64 32` so that nobody has seen it.
A release runs through `infinitary-secrets-axi inject`, which hands it to the script alone after the captain's approval.
First install the clone's packages, with `pnpm install --frozen-lockfile` in it; then, from the root of a checkout at the same commit, such as the clone itself:

```
infinitary-secrets-axi inject \
  --env '{"ENCEPHALON_RELEASE_KEYCHAIN_PASSWORD":"<its reference>"}' \
  --reason 'Sign and notarize Encephalon <version>' --id <a name for this run> \
  -- node scripts/encephalon-release-mac.mjs release <version> --source <a fresh clone of the tag>
```

Secrets starts the script from a private copy of that one file, in a folder of its own (`docs/secrets.md`, "The recipient"), where the files it imports are missing.
The copy loads them from the folder the command started in, and refuses unless that folder's `scripts/encephalon-release-mac.mjs` is the same file, so the command starts in the root of the checkout whose script it names (`tests/encephalon-release-mac.test.ts`).
Secrets keeps the run's output private: `inject` answers with a receipt whose `request` is the run's own id, `infinitary-secrets-axi status <that request>` (never the `--id` name) reads its state and exit status, and only a run from a terminal shows the script's own lines.

The captain's approval of that run is what lets the key sign: one approval for one run, or a standing approval for an automatic release.
While the keychain is open, a program already running as the captain could still sign with it; the lock narrows that to the minutes a release takes and does not remove it.

Installing a build on the Mac Mini is a whole replacement, never a copy over the old app: move `~/Applications/Encephalon.app` to the Trash, then `ditto` the new `Encephalon.app` there.
Copying over an existing bundle keeps its old files, which the signature does not cover, and `codesign --verify --deep --strict` then fails with "a sealed resource is missing or invalid".

### Windows signing

**Decided:** unsigned until a release.
Kun's Windows installer is not signed either, so Windows shows two warnings on install; click through them on the captain's own PCs.
Buy a Windows code-signing certificate before any release.

### Update feed

**Decided (2026-12-18):** Encephalon has its own update feed on the Mac Mini, for Linux, Mac and Windows.
The feed is private to the captain's Tailscale network, so nothing becomes public: that keeps this section's earlier rule that builds are not made public before a release (01, and the Windows certificate above).
The Mac Mini builds and signs each version.
Version 0.1.31 is the first build that carries the feed's address; it is installed by hand on each computer, and 0.1.32 is the first version Check for updates finds.
Builds with no number of their own keep reporting the leftover 0.1.30.
A Windows PC that runs work for the Mac Mini is told of the new version and installs nothing itself, by the update checker's own rule: the captain runs its installer from the feed's `/releases/` page.
A Linux work computer gets its build from the Mac Mini through Devices (`docs/devices.md`, "Infinitary for another system"), from the feed's builds file.

#### The feed host

**Decided (2026-12-18):** the feed lives on the Mac Mini, private to the captain's Tailscale network.
Only devices on that network can download; the cost is nothing.
The Mac Mini runs the standalone Tailscale app, which forwards ports but cannot serve a folder, so a small file server of Encephalon's own sits behind `tailscale serve`.

| Part | Value |
| --- | --- |
| Folder | `~/.encephalon/update-feed/`, with `feeds/` (the feed files, never cached) and `releases/v<version>/` (each version's files and their `.sha256` files, cached as immutable) |
| Server | `scripts/encephalon-update-feed-server.mjs` (`tests/encephalon-update-feed-server.test.ts`). It holds no secrets and imports nothing from the checkout |
| What it answers | `GET` and `HEAD`, with byte ranges, for files under `feeds/` and `releases/` only. Anything else is a 404, other methods a 405. A link or `..` cannot lead out of the folder. `/releases/` is an index page of each version's files, newest first |
| Listens on | `127.0.0.1:47831` (`ENCEPHALON_UPDATE_FEED_PORT` changes it). 47831 is no port of any Infinitary or Encephalon program |
| Kept running by | the LaunchAgent `com.tfbizzle.encephalon.update-feed` (`~/Library/LaunchAgents/`, `RunAtLoad` and `KeepAlive`), which runs a copy of the script at `~/.encephalon/update-feed-server/server.mjs` with its log beside it, so the server outlives any checkout |
| Reached at | `https://tfbss-mac-mini.tail179aad.ts.net/`, set once with `tailscale serve --bg --https=443 http://127.0.0.1:47831`. The Mac app's command line is `/Applications/Tailscale.app/Contents/MacOS/Tailscale`. Turn it off with `... serve --https=443 off` |

After the script changes, copy it over `~/.encephalon/update-feed-server/server.mjs` and run `launchctl kickstart -k gui/$(id -u)/com.tfbizzle.encephalon.update-feed`.

Shares nothing with the official Infinitary: the name, the port (the official app listens on 47623, Encephalon's app on 47723), the folder (`~/.infinitary` against `~/.encephalon`) and the label (`com.getinfinitary.infinitary.*` against `com.tfbizzle.encephalon.*`) are all different, and the Tailscale address serves only this server.

Checked on the Mac Mini when it was set up: a test file read through the address from the Mac Mini and from two Linux devices on the tailnet, and removed afterwards.

`packaging/release-source.json` names this feed (`downloadBase` `https://tfbss-mac-mini.tail179aad.ts.net/`, `releasePage` `https://tfbss-mac-mini.tail179aad.ts.net/releases/`), never Kun's, or Kun's updater could replace Encephalon with Infinitary (see 11, B1).
`tests/encephalon-release-trust.test.ts` holds both values, and `packaging/alpha-notice.txt` names the host as who an update check tells.
The address puts the Mac Mini's Tailscale name in the public repository; only devices on the captain's network can use it.

#### Releasing to the feed

**Decided (2026-12-18):** Encephalon's own script, `scripts/encephalon-release.mjs`, releases all three systems, stable channel only.
Kun's `release.yml` stays off: it signs the Mac app on GitHub with a key kept there and waits on runner labels nobody serves here.
The script holds no GitHub credential: the crew does the GitHub steps with the app's own GitHub tools, and the script takes the downloaded files.
It has three commands:

- `plan` (the default) prints the next version, main's head and the tag to make, and changes nothing.
- `take-downloads --version V --commit C --windows <folder> --linux-x64 <folder> --linux-arm64 <folder>` checks that the tag `encephalon-v<V>` sits on C and that V is the next patch above the newest other `encephalon-v` tag, never below 0.1.31, checks each folder against its `SHA256SUMS`, and keeps copies.
- `release --version V` says what it would do, and with `--go` (the captain's go) does it.
  Run again after a stop, it carries on from the last step it finished; an ask for the key that ended without success is asked again under a new request.

In order, a release:

1. numbers the next patch above the newest `encephalon-v` tag, never below 0.1.31; the crew tags main's head `encephalon-v<version>`;
2. has the crew run `windows.yml` at the tag with `clean_check` off and no version typed, and `linux-packages.yml` at the tag (both take the tag's version, and fail when a built file's name does not carry it or the tag's tree lacks a file they run), on GitHub's hosted machines, wait for both, and download every file of the `windows-installer`, `linux-packages` and `linux-packages-arm64` artifacts, with their folders (`SHA256SUMS` lists the recipes in `aur/` and `nix/` too);
3. takes the downloads (`take-downloads`), after which the crew deletes the runs' artifacts, which any signed-in GitHub user can download while they last;
4. clones the tag and builds, signs and notarizes the Mac app through `scripts/encephalon-release-mac.mjs` under Secrets (the captain approves the key each time, "The release keychain" above), then packs its zip and disk image;
5. writes the feed files with `scripts/release-feeds.ts`, stable channel only, for Mac, Windows and Linux;
6. places `releases/v<version>/` files and their `.sha256` sidecars, reads each back through the feed's address, and only then switches the feed files, the Mac feed last;
7. keeps the newest 6 versions' folders.

The order in step 6 is a rule: no feed file changes before every placed file and sidecar reads back through the address with the digest it was placed with.
`scripts/encephalon-feed-publish.mjs` holds it and `tests/encephalon-release-path.test.ts` checks it on the real code for every failure point of 1 to 4 files, with a check against a feed folder served by the real file server.
An installed copy reads the feed files, so a feed that named a version before it could be downloaded whole would offer an update that fails.
Each version is about 1.6 GB, so 6 versions take about 10 GB of the Mac Mini's disk.

The Linux recipes in a release (`.PKGBUILD`, `.nix`) name the feed's own `releases/v<version>/` files, since no tap is published (`docs/linux-packages.md`, "Arch, Omarchy and NixOS"), and are placed beside the packages.
The disk image on the feed is not signed or notarized itself; the app inside it is notarized and stapled, and the updater and Devices use the zip.

### Kun's hosted services to replace or switch off

| Service | Used for | Decision |
| --- | --- | --- |
| `downloads.getinfinitary.com` | Update downloads | Done: Encephalon's own feed on the Mac Mini (07) |
| Usage stats host | Anonymous usage stats; set at build time, so source builds send nothing | Switch off, or own collector later |
| `push.getinfinitary.com` | Phone push notifications | Later, with the iPhone app |
| `diagnostics.getinfinitary.com` | Diagnostics | Switch off or replace |
| `docs.getinfinitary.com` | Help links | Open, see 11 B7 |
| `share.getinfinitary.com` | Cards shared as links | Switched off: the app names `share.encephalon.invalid` (11 B14) |
