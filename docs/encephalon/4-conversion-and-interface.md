# Encephalon planning · Conversion inventory, interface map and design direction

Part of the Encephalon planning docs (4 files, in `docs/encephalon/`).
Start with 1-overview.md.

Sections are numbered §01 to §12; a reference such as "see 03" or "(11, A)" means that section. §01 in 1-overview.md; §02 in 1-overview.md; §03 in 2-fork-and-workflow.md; §04 in 2-fork-and-workflow.md; §05 in 3-infrastructure.md; §06 in 3-infrastructure.md; §07 in 3-infrastructure.md; §08 in 4-conversion-and-interface.md; §09 in 4-conversion-and-interface.md; §10 in 1-overview.md; §11 in 4-conversion-and-interface.md; §12 in 2-fork-and-workflow.md.

## §11 · Conversion inventory: everything that still points at Kun or Infinitary

Status: **Inventory complete; strategy decided; some items open** · Mapped 2026-12-09 from the Infinitary source in two passes (names, domains, accounts, IDs, then a verification pass with different search terms and a scan of every web address the app's code names).

The conversion phase makes the fork Encephalon's own before any redesign starts: own identity, own data, nothing reporting to or depending on Kun's accounts, and words that say Encephalon.

### Strategy: rename the surface, not the plumbing

**Decided (2026-12-09).**

Kun's own rename (Firstmate 3000 to Infinitary, `docs/infinitary-rename.md`) took 11 steps and renamed every internal code name too.
Encephalon should not repeat that.
Two kinds of name exist:

| Kind | Examples | Encephalon |
| --- | --- | --- |
| **Surface**: what a person, an operating system or an outside service sees | App name, bundle ID, data folders, update feed, push relay, sign-in app, team IDs, user-facing words | **Change** |
| **Plumbing**: internal code names that point at no one | 198 `INFINITARY_*` settings, `inf:` channels, `window.infinitary`, `data-inf-*` hooks, `infinitary-*-axi` crew task commands, `mcp__infinitary__*` tools, `.infinitary/` project folder | **Leave as is** |

One plumbing name is a system name too, and Encephalon changes it: the captain's own command and its Claude Code skill are `encephalon-axi` (decided 2026-12-16, ENCE-61), because two apps on one computer cannot both own `/usr/local/bin/infinitary-axi` or `~/.claude/skills/infinitary-axi`.
The same holds for any name two installed apps would write to the same place: the remote Linux account and AppImage file, the `dpkg` package name, the overflow folder, the developer scripts' WSL names.
The crew task commands stay `infinitary-*-axi`: they live inside each app's own bundle and are put on a path only for a task's shell.
Two settings are a person's own too, and Encephalon changes them (decided 2026-12-16, ENCE-65): the captain's command reads its data folder from `ENCEPHALON_DATA` or `ENCEPHALON_INBOX`, because a person sets them in a shell that an Infinitary on the same computer reads as well, and either app's variable would send the other's command to the wrong door.

Why leave the plumbing: it does not point at Kun, renaming it would touch thousands of lines that conflict with every upstream merge, and the `inf:` channels are the protocol between computers, so renaming them would break pairing with phones and work computers.

Keep the identity table's spelling as `inf`.
Never add a new spelling after it: the app moves an older spelling's data folder into the newer one (`src/core/folderMove/`), which would move a real Infinitary install's data into Encephalon.

### A. Identity and data separation

Must be done **before Encephalon first runs on a Mac that also has Infinitary**.

| # | Item | Where | Action |
| --- | --- | --- | --- |
| A1 | Bundle ID and app names | `src/shared/codeNames.ts`, `APP_IDENTITIES.inf` (`com.getinfinitary.infinitary`, "Infinitary", "Infinitary Dev") | Change values in place. **Decided (2026-12-09): bundle ID `com.tfbizzle.encephalon`.** The development app adds `.dev`, as Infinitary's does; A4 and A8 follow |
| A2 | Data folders | `src/shared/userDataFolders.ts` (`infinitary`, `infinitary-dev`) | `encephalon`, `encephalon-dev` |
| A3 | Packaged app ID, product and file names | `electron-builder.yml`, `.dev.yml`, `.win.yml`, `.linux.yml` (`appId`, `productName`, `artifactName`, Linux `packageName`, `maintainer`, `synopsis`). `electron-builder.yml`: `mac.identity`, `dmg.title`, `copyright`. `.dev.yml`: `extendInfo.CFBundleDisplayName`. `.win.yml`: `win.executableName`, `nsis.shortcutName`. `.linux.yml`: `linux.executableName`, `desktop.entry.Name`, `StartupWMClass`, `extraMetadata.desktopName` and `homepage`, `vendor`, `description` | Encephalon values |
| A4 | Background service labels | Derived from the bundle ID (`.work`, `.run`, `.dev.work.service`, `.fseventsd-restart`), and the Mac preferences, caches and saved-state paths | All follow A1 |
| A5 | Saved-passwords Keychain item | Chromium's `<name> Safe Storage` item in the Mac Keychain and the Linux Secret Service. `<name>` is Electron's app name, which comes from `package.json` `name`, so today it is `infinitary Safe Storage` | Follows A11, not A1. Of the strings in `src/main/host/`, only Infinitary Saved Passwords, Task Command, Disk Discovery and File Copy are process labels; the Secrets names are real items (A12) |
| A6 | Tailscale device names | `src/shared/tailscale.ts`, `tailscaleHostname` prefix `infinitary-` | `encephalon-` (state folder already sits in the data folder) |
| A7 | App's own git author | `src/core/workspace/git.ts` (`APP_GIT_NAME`, `APP_GIT_EMAIL`: `Infinitary <infinitary@localhost>`) | `Encephalon <encephalon@localhost>` |
| A8 | Local development signer | `scripts/local-codesign.mjs` ("Infinitary Local Dev", `~/.infinitary/local-codesign`), `LOCAL_SIGNING_IDENTIFIER` (`com.getinfinitary.infinitary.dev`), which must equal the dev `appId`, and the keychain file name `infinitary-local.keychain-db` | Encephalon name and folder, so the two never share a dev certificate |
| A9 | Linux package, command and install path | `infinitary`, `/opt/infinitary/infinitary` (`electron-builder.linux.yml`, `packaging/linux/`). The polkit action `app.infinitary.secrets.approve`: `src/main/host/linuxFreshAuthentication.ts` (`POLKIT_ACTION`), `packaging/linux/polkit/`, the deb and rpm file lists in `electron-builder.linux.yml`, and `scripts/check-linux-package.sh`. Both packages install that same file, so the second install fails | `encephalon` |
| A10 | Pairing link scheme | `infinitary://join?` | **Decided (2026-12-09): change to `encephalon://join?`**, so each app refuses the other's link. On desktop no OS opens the link: no desktop build registers the scheme, and the link is pasted. Only Kun's iPhone app registers `infinitary://`, and phones are parked; it will refuse Encephalon's link. The change: `PAIRING_LINK_PREFIX` in `src/shared/devices.ts`; `PAIRING_LINK_PREFIXES` holds that prefix alone (contract change `encephalon-pairing-link-alone`), so a side reads `encephalon://` and refuses `infinitary://` and Firstmate 3000's `firstmate3000://`; the placeholder in `src/renderer/src/devices/JoinAnotherMac.tsx`; about 9 test files that type the old link; and the data-folder list in `src/shared/phoneLink.ts`, which joining by address searches (`infinitary`, `infinitary-dev`), or it reaches the official Infinitary's folder. Lands before the baseline connects work computers (order of work, step 4). While phones are parked the desktop offers no phone app: `OFFER_PHONE_APP` in `src/shared/sitePages.ts` is off, so Settings → Devices draws no + A phone, `encephalon link` takes no `--phone`, and the first mate is told that this build pairs no phone and gets no Connect your phone card for `device-invite` with how `phone`, since the store page is Kun's app, which refuses an Encephalon link. Kun's journeys of the phone panel, of the first mate's phone card and of `link --phone` still run on every change: a development or end-to-end run reads upstream's profile (`docs/encephalon/2-fork-and-workflow.md`, "The profile"), which a packaged app ignores |
| A11 | `package.json` `name` | `infinitary` → `encephalon` | Sets Electron's app name: the Safe Storage item (A5), the Windows per-user install folder `%LOCALAPPDATA%\Programs\<name>`, the updater cache `<name>-updater` and the Linux window class |
| A12 | Secrets item names | `nativeSecrets.ts`, `linuxSecretCustody.ts` | Encephalon names for both flavors. Without this, both apps use one Secrets key, and a reset in either app tries to delete it |
| A13 | Managed-policy names (applied with the v0.8.17 sync) | `src/core/policy/readPolicy.ts`: `POLICY_DOMAIN` `com.tfbizzle.encephalon`, `POLICY_REGISTRY_KEY` `SOFTWARE\Policies\Encephalon`, `C:\ProgramData\Encephalon`, `/Library/Application Support/Encephalon` and `/etc/encephalon` | Encephalon's, applied. Matters only where an administrator sets a policy |
| A14 | Connection port | `src/shared/connection.ts`, `CONNECTION_PORT` (Infinitary's is 47623) | `47723`, applied. Encephalon listens for other computers there and names it in every link. On Infinitary's port the second app to start cannot listen, and a computer that dials Encephalon reaches Infinitary, which its key check refuses. 47723 is unassigned at IANA. `MCP_OWN_APP_PORT` (47613) stays as it is: the sign-in return port is held only while a sign-in runs |
| A15 | Standby copy link port | `src/shared/standbyPeers.ts`, `COPY_LINK_PORT` (Infinitary's is 47624) | `47724`, applied: the connection port plus one, unassigned at IANA. On Infinitary's port, a computer that keeps a copy for both apps gives the second to start a port the system picks at each start, which a firewall rule written for the fixed port keeps out |
| A16 | Local network announcement | `src/core/devices/announce.ts`, `ANNOUNCE_SERVICE` (Infinitary's is `_infinitary._tcp`) | `_encephalon._tcp`, applied. Under one service name Bonjour renames the second home, and a computer that lost its home's address dials both and is refused by the wrong one. Kun's phone apps browse `_infinitary._tcp` and stay as they are; phones are parked (I) |
| A17 | Windows firewall rule name | `src/shared/homeAddresses.ts`, `windowsFirewallWay` | `OWN_APP_NAME`, applied. The line a Windows home suggests makes a rule for Encephalon's program and port, so it carries Encephalon's name |
| A18 | Task channel inherited from the program that started the app | `src/core/hostEnv.ts`, `hostEnv` and `hostPath` | Applied. An Encephalon started from an Infinitary crewmate's shell inherits that task's `INFINITARY_AXI_*` variables, `INFINITARY_LOAD_HOLD` and Infinitary's `axi-bin` folder on the search path. `hostEnv` hands a child none of them, so an `infinitary-*-axi` command a child runs never reaches Infinitary's task; a task's own shell gets Encephalon's from its grant |
| A19 | The files command's refused places | `src/core/files/fileReach.ts`, `protectedPlaces` | Applied. The command refuses the sign-ins and keys in the official Infinitary's data folders beside Encephalon's (`INFINITARY_USER_DATA_FOLDERS`) as it refuses Encephalon's own, and the release signing keychain's folder. It refuses the backups in `~/Encephalon-backups` and its encrypted image too, whose snapshots hold the same sign-ins and keys (`docs/files.md`, "What is refused") |
| A20 | Whose programs are the crew's | `src/core/placed/infinitaryBeside.ts`, `src/core/placed/loopbackCaller.ts` | Applied. A program the official Infinitary on the same computer started is the crew's to Encephalon's doors too, so its crew never answers a yes or runs `encephalon-axi` as the captain (`docs/axi-commands.md`, "Never the crew's"). Known limit: the official app's own doors do not know Encephalon's crew, and nothing in Encephalon can change that |
| A21 | A Windows PC's own copy of the app (applied with the v0.8.20 sync) | `src/core/helper/windowsCopy.ts` (`InfinitaryWork`, `InfinitaryWorkDev`, `Infinitary.exe`) | `EncephalonWork`, `EncephalonWorkDev` and `${OWN_APP_NAME}.exe`, applied, so Encephalon's copies never share a folder with the official app's |
| A22 | A live evaluation's door to the running app | `scripts/evals/caseChannel.ts`, `leaveTaskShell` | Applied. Encephalon's launchers find the person's door through `ENCEPHALON_DATA`, so a live evaluation points that variable at a folder with no door |
| A23 | The app's git route to code hosts | `src/core/forge/gitEndpoint/gitEndpoint.ts` | Its refusals, its `Basic realm` and the user agent it sends to the code host use `OWN_APP_NAME`, applied. The credential helper's user name `infinitary` stays, since the shipped helper `resources/git-credential-infinitary` prints it |

### B. Kun's services and accounts

| # | Item | Where | Today | Action |
| --- | --- | --- | --- | --- |
| B1 | Release repository, update and download addresses | `packaging/release-source.json` | `infinitary-labs/infinitary-apps`, `downloads.getinfinitary.com` | Point at Encephalon's own repo. **Also redirects in-app feedback and the freeze recorder, which read the same file.** **Done (2026-12-18):** `downloadBase` and `releasePage` name the update feed on the Mac Mini's Tailscale address (07). Naming one rewords the lines `release.yml` writes beside the notice in the same change (`docs/alpha.md`, "The lines beside the notice") |
| B2 | Updater's trusted signer | `packaging/release-identity.json` | Kun's company team `Y44V95NP6K` | Captain's team (07) |
| B3 | Release signing teams | `scripts/release-signing-team.ts` | `Y44V95NP6K` and Kun's personal team `9T2J7MNUP9` | Captain's team |
| B4 | Phone push relay | `src/shared/phonePush.ts` (`PHONE_PUSH_RELAY`), generated phone contracts | `push.encephalon.invalid`, a host that never resolves, so nothing reaches Kun's relay | Switched off: phones parked (12). Name Encephalon's own relay when the phone apps return; the parked `ios/` tests still type Kun's relay and move with that work |
| B5 | Usage stats and diagnostics | `electron.vite.config.ts` (`INFINITARY_UMAMI_HOST`, `_WEBSITE_ID`), `src/core/telemetry.ts` | Off in builds without those settings. No host stands in for a missing one, so a build with only a website ID still sends nothing, and what a configured build sends names Encephalon | Keep unset. Off by default in Encephalon's builds |
| B6 | GitHub sign-in app | `src/core/forge/providers/github/oauth.ts` (`GITHUB_OAUTH_CLIENT_ID`, the Encephalon OAuth App owned by TFBizzle) | Sign-in shows the "Encephalon" app, registered under TFBizzle with device flow and no secret; the token stays on the captain's machine | Done: the ID is swapped |
| B7 | Website, privacy, downloads, docs links | `src/shared/sitePages.ts` | The desktop draws no privacy policy link and no docs site link (`LINK_UPSTREAM_SITE` is off), `DOWNLOADS_PAGE` is the release page in `packaging/release-source.json`, and the Wrapped picture's corner names Encephalon. The parked phone apps and the `docs-site/` pages still name Kun's sites | **Decided (2026-12-16): switch off** |
| B8 | Homebrew taps and the model starter list | `src/core/update/updateChannels.ts` (`TAP`), `tapPublication.ts`, `src/core/update/releaseSource.ts` (`PUBLIC_RELEASE_NAMES`, `STARTERS_URL`), the Homebrew release scripts | `TAP` holds Encephalon's own names (`TFBizzle/homebrew-tap`, `encephalon` casks, `encephalon-v` and `encephalon-alpha-v` tags, `encephalon-updates.json`, `encephalon-builds.json`), at which nothing is published, so Kun's tap is never read. The starter list is `encephalon-starters.json` on the release source's feed and is off while that feed is (`docs/model-lists.md`) | No tap is published; off for good. `FIRSTMATE_TAP` stays, for a copy brew installed from Firstmate 3000's tap. A release publishes nothing on that tap either: `oldCaskChannels` in `packaging/encephalon-profile.json` lists no channel (`docs/alpha.md`, "The old-cask switch"). A release and its rehearsal run no step against Encephalon's own unpublished tap either: `tapChannels` in `packaging/encephalon-profile.json` lists no channel, and a rehearsal rehearses the old-cask switch only for a channel that switch lists (`docs/alpha.md`, "Casks and update targets") |
| B9 | "Follow on X" and "star the repo" prompts | `src/shared/releaseTracking.ts` (`@getinfinitary`, `STAR_PROJECT`), `src/core/releaseNotes/briefing.ts`, `src/core/forge/starRead.ts` | Asks the captain to follow and star Kun | Switch off or repoint |
| B10 | Security and support contact | `.github/ISSUE_TEMPLATE/*`, Linux `maintainer` (`help@getinfinitary.com`) | Kun's address | Captain's address |
| B11 | Release announcements | `scripts/release-announce.ts`, `x-announcement.ts`, `release-announce.yml` (X and Discord secrets) | Kun's channels | Off for good |
| B12 | App Store listing and review | `packaging/app-store/` (13 languages), `app-store*.yml`, `kunchenguid/app-review-submit` | Kun's listing | Off: phones parked (12) |
| B13 | Release notice in cask caveats and release notes | `packaging/alpha-notice.txt` | Encephalon's own: it names TFBizzle as the maker, Encephalon's repository as the public home and that repository's issues as the contact, and says the build sends no usage events while it has no Diagnostics destination, and names the update feed's host as who an update check tells (`docs/alpha.md`, "The alpha notice") | Done, and reworded with the feed (B1). Reword it again in the change that names a Diagnostics destination (B5) |
| B14 | Card links' share service and page | `src/core/cardLinks/shareService.ts` (`SHARE_SERVICE_ADDRESS`), `scripts/build-share-page.ts`, `src/share-page/` | `share.encephalon.invalid`, a host that never resolves, so no card, vote or note reaches the official app's share service at `share.getinfinitary.com`. Sharing a card finds the service unreachable. The share page's build script and page still name the official app's addresses: they build the page that service hosts, and Encephalon publishes none | Switched off with upstream v0.8.20, which brought card links. Name Encephalon's own service if it ever runs one |

The scan of every web address in the app's code found no other service Kun controls: everything else is a model provider, a code host, an integration or a test example.
Each sync looks again at the addresses its release adds.

### C. Built-in behavior aimed at Kun's project

| # | Item | Where | Action |
| --- | --- | --- | --- |
| C1 | Feedback | `resources/runbooks/feedback/`, `src/core/feedback/` | `/feedback` files an issue for "Infinitary's maker". After B1 it goes to Encephalon's repo, which is public, so anyone can read a filed issue. **Decide**: keep that way or turn off |
| C2 | Moving from Firstmate | `resources/runbooks/from-firstmate/`, welcome and greeting text (`src/shared/welcome.ts`, `stageGreeting.ts`) | Turn off; not relevant |
| C3 | Outside contributions | `scripts/intake/`, related workflows | Off for good |
| C4 | The app's knowledge of its own source | `src/core/pi/piResources.ts` says the source is public at Kun's repo | Say Encephalon's source is public at its own repo (applied) |
| C5 | **Bundled source code** | `electron-builder.yml` ships the whole git-tracked tree as `self-source/` in every packaged build, so the first mate can read its own code | **Decided (2026-12-09): keep the source in every build** while builds stay on the captain's computers; decide again before a build leaves them. Keeping it needs no work. Each build carries 16,163 files, 201.5 MiB; the app needs only 6.4 MiB of it to run (`resources/runbooks`, `resources/personal-workspace`, `.claude/skills/infinitary-design`). The rest lets the first mate and crewmates read the app's code. Once these docs are in `docs/encephalon/`, builds carry them too |
| C6 | Other runbooks (architecture, batches, care, delivery, heartbeat, testing and more) | `resources/runbooks/` | Keep: general, not about Kun |

### D. Words people and models read

| # | Item | Size | Action |
| --- | --- | --- | --- |
| D1 | Message catalog | On main `0a57aa5`, 5,364 "Infinitary" in 326 files across 12 languages, 444 in English (442 in message text, 2 in message names). Stable v0.8.16 has 4,503 in 299 files. It grows each release (1,451 at v0.8.5, 2,606 at v0.8.10), which strengthens option 2. No message takes the name from a placeholder; the rule is the only hook. | **Decide the method** (see below) |
| D2 | The first mate's prompts and contract | `src/core/prompts/` holds 69, of which 64 are in `contract-revisions/*.md`, a history of the contract that is counted, never served. The served prompts are string literals in `src/core/pi/piResources.ts` and many other files. `src/core/pi/` holds 35, 29 outside tests. | Keep Kun's text; models learn the on-screen name from one naming line (see below) |
| D3 | Runbooks | `resources/runbooks/`: 48 in 13 files. The app reads them at run time from the bundled source copy (`self-source/resources/runbooks`), not through a compile step. | Keep Kun's text (see below) |
| D4 | "Infinitary Labs, Inc." | The catalog holds "Infinitary Labs" without ", Inc." in one message per language (`settingsSharingUpdateCheck`). ", Inc." lives in packaging (copyright, Linux vendor and maintainer, release-identity signer), under A3, B2 and B10. `LICENSE` and `NOTICE` also name it. | The catalog message names who receives the update check, so it must not become the captain's name; reword or hide it with B1 and B5. **Applied: both.** `product-name.json` rewords Kun's message in the compiled words, and Settings → General → Sharing no longer draws it: its own line (`settingsSharingUpdateCheckTo`) names the host of the feed in B1 as who is told, and is absent while B1 names no feed (`UPDATE_FEED_HOST` in `src/shared/sitePages.ts`). Packaging, card bundles: captain's own name or company. **Decided (2026-12-09): TFBizzle**, the copyright name chosen in the fork setup plan. It replaces Infinitary Labs, Inc. in `electron-builder.yml` `copyright`, `package.json` `author` (the Windows publisher) and `electron-builder.linux.yml` `maintainer` and `vendor`. `mac.identity`, `packaging/release-identity.json` and `scripts/release-signing-team.ts` take the name Apple puts on the signing certificate, from the captain's Apple team. `LICENSE` and `NOTICE`: the MIT License asks that Kun's copyright line stay, with TFBizzle's added beside it |
| D5 | Vocabulary rules | Design skill `copy/Vocabulary.prompt.md` | Add Encephalon as the product name |
| D6 | On-screen words outside the catalog | About 400 English-only code strings | See "D6: on-screen words outside the catalog" below |
| D7 | Lowercase `infinitary` as a command or an account | Two English messages (`shellGateCommandsMac`, `devicesHomeAccountAsk`) | **Applied.** The rule leaves lowercase names, so each message takes the name from a placeholder the code fills: `{command}` from `APP_COMMAND` (`src/renderer/src/app/firstRunGateWords.ts`) and `{account}` from `HOME_ACCOUNT` (`src/shared/homeAt.ts`), both `encephalon` |

**Decided (2026-12-09): build-time substitution (option 2).**
Kun's catalogs and prompts stay untouched.
First job: confirm it works safely, with rules so it never changes links, Kun's project names or quoted history.

Checked 2026-12-09: safe for the window's words, not as a blanket step for prompts.
A narrow rule run through Kun's own message compiler on all 12 languages kept his message check passing.
The same swap on prompts and runbooks would break redaction and rename names the operating system reads.
Step 3 built it as `product-name.json` and `scripts/product-name.ts`, and `tests/product-name.test.ts` holds the facts across the languages.
Only the app's own build says Encephalon (the captain's choice): the unit tests and the journeys check Kun's words, and `tests/product-name.test.ts` proves the swap on every message in every language.
The journey requests wait for the GitHub checks.

**Decided (2026-12-09): one naming line in the prompt.**
Prompts and runbooks keep Kun's text; models learn the on-screen name from one naming line added to the prompt, for example: "On screen this app is called Encephalon; commands, tools and folders keep their infinitary names."

The two options considered:

1. **Edit every catalog file.**
   Simple, but every upstream change near those 5,364 mentions (4,503 on stable v0.8.16) becomes a merge conflict.
2. **Substitute at build time.**
   Leave Kun's catalogs untouched and replace the product name when messages are compiled (`scripts/generate-messages.ts`), applied to the desktop outputs only, in Encephalon's builds only, through a 3-line hook in `writeCompiledMessages` and `inlineCatalogPlugin`.
   Prompts and runbooks keep Kun's text; models learn the on-screen name from one naming line in the prompt.
   Far fewer conflicts.
   Feasibility to confirm.

#### D6: on-screen words outside the catalog

About 400 English-only code strings name Infinitary and never pass through the catalog.
They include the command-line helper's terminal output (`src/core/helper/words.ts`, 49), remote setup progress (`src/shared/remoteLogin.ts`, 46), start-at-boot and Task Scheduler descriptions, error texts, the tray tooltip (`src/main/trayIcon.ts`), native dialog titles (`src/main/app.ts`, `src/main/personWord.ts`) and the sign-in finish page's title (`loopback.ts`, `viewBackend.ts`).

Kun's raw-words check ledgers these and moves them into the catalog over time; the rule covers each one once it moves.
Recommended: the tray tooltip, dialog titles and finish page title take the app name from `APP_IDENTITIES` in the identity change, with the first-run Mac command path (`firstRunGateWords.ts:67`) following the product name.
The rest can wait for Kun.

What outside services and providers see as a client name comes from `OWN_APP_NAME` and `OWN_COMMAND` (`src/shared/codeNames.ts`), not the word rule: the MCP sign-in name, the Slack app manifest, the download quarantine mark, Claude's entrypoint label, Codex's and Antigravity's client info, the User-Agents and the usage report's service name.
No provider checks any of them against a fixed list.

### E. Plumbing left as is

`INFINITARY_*` settings (198), `inf:` channels, `window.infinitary`, `data-inf-*`, `@infinitary/ui`, `infinitary-*-axi` crew task commands, `mcp__infinitary__*`, `refs/infinitary/*`, `.infinitary/` project folder, internal process labels.
None points at Kun.

The exception is the two variables the captain's command reads in a person's own shell, `ENCEPHALON_DATA` and `ENCEPHALON_INBOX` (`resources/axi-bin/encephalon-axi`, the Settings line in `src/core/integrations/providers/inbox.ts`): the strategy above says why.

### F. Repository paperwork

| Item | Action |
| --- | --- |
| `README.md`, `CONTRIBUTING.md`, `CLA.md` | Replace with Encephalon's own; keep `LICENSE` and `NOTICE` (02) |
| `CHANGELOG.md`, `release-notes/` | Kun's history. Leave; start Encephalon's own notes separately |
| `docs/` | Kun's docs stay as the reference for how the app works |
| `docs-site/` | Kun's public docs site. Not used |
| `.github/ISSUE_TEMPLATE`, `pull_request_template.md` | Repoint or remove |
| `tests/` fixtures naming Kun's repos | Leave: recorded history |

### G. Versions and tags

The mirror brings Kun's `vX.Y.Z` tags.
Encephalon's own versions must not collide with them.

**Decided (2026-12-09): Encephalon's own plain version numbers, starting at 0.1.0, tagged `encephalon-vX.Y.Z`.**
Bare `vX.Y.Z` tags stay Kun's alone; the update factory syncs only those.

- Kun's version plus a suffix was ruled out: `src/shared/semver.ts` reads `0.8.16-encephalon.1` or `0.8.16+encephalon.1` as neither stable nor alpha, so the updater and the release notes refuse it.
- Kun's release script numbers from the newest bare `vX.Y.Z` tag, so unchanged it would give Encephalon's first release Kun's next tag name.
- Alphas, if kept (07): `X.Y.Z-alpha.N`, tagged `encephalon-alpha-vX.Y.Z-alpha.N`, as Kun's are.
- Now, while builds are installed by hand: stamp each build with its own number (`-c.extraMetadata.version=…`) and tag its commit.
  Without a new number per build, Devices cannot tell an old copy from a new one.
- **Done (2026-12-18):** `scripts/encephalon-release.mjs` numbers the next patch above the newest `encephalon-v` tag, never below 0.1.31, and tags main's head (07, "Releasing to the feed").
  It reads the tags itself, so Kun's scripts below stay as they are while `release.yml` is off.
- Later, if Kun's release workflow is switched on (05): point `stable_tags` and the `refs/tags/v…` lookups in `scripts/resolve-release.sh`, `scripts/release-notes.ts` and `scripts/release-signing-team.ts` at `encephalon-v`; stop numbering from Kun's `release-notes/archive.json`.
  `TAP_TAG_PREFIX` is `encephalon-` already, with the tap names (B8).

### H. Kun's checks that touch the rename

| Check | Effect |
| --- | --- |
| `scripts/old-names.ts` (old-name ledger) | Watches Firstmate 3000 names only; will not refuse Encephalon |
| `scripts/encephalon/surface-names.ts` (Encephalon's name ledger) | Fails any Infinitary name no rule or ledger row classifies; runs in the sync's step 5 and on every pull request (`.github/workflows/surface-names.yml`) |
| `tests` for `codeNames.ts` and folder names | Must be updated with A1 and A2 |
| `scripts/raw-words.ts` | New words go through the catalog |
| Card and frame snapshots | May show the new name; regenerate |
| `tests/release-contract.test.ts` | It pins `appId`, `productName` and `mac.identity` |
| `.github/workflows/verify.yml` line 823 | It checks `Infinitary Dev.app` opens `infinitary-dev` |

### I. Phone apps (parked, 12)

| Item | Where |
| --- | --- |
| iPhone bundle IDs (`com.getinfinitary.app`, `.glance`, `.push`, `.widget`, `.notifications`) and team `Y44V95NP6K` | `ios/` project, entitlements, `ExportOptions.plist` |
| Android application ID `com.getinfinitary.app` | `android/` |
| Push relay and generated contracts | `PhoneContract.generated.swift` / `.kt` |
| Nearby's service name `_infinitary._tcp`, which finds no Encephalon home since A16 | `ios/Infinitary/Info.plist` (`NSBonjourServices`), `ios/Infinitary/InfinitaryApp/NearbyMacs.swift`, `android/app/src/main/kotlin/com/getinfinitary/app/NearbyComputers.kt`, and `docs/ios.md` and `docs/android.md`, which name it |

### Order of work

**Decided (2026-12-09): a series in this order, one step at a time.**
Each step is its own task, pull request and merge card.
Step 1 lands alone and is checked on the Mac Mini beside Infinitary before later steps build on it.
A snapshot of the Mac Mini's records comes right before step 1's check and before step 4 (10, Backups).
Step 4 needs steps 1 to 3 merged: the trial sync merges into `main`, and repository rules are read from the default branch only.

1. A1 to A9, A11 to A13 and B1 to B3 in one change: identity, data, release target, signing team.
   Verify on the Mac Mini beside Infinitary.
2. B5, B9 to B11 and C2 to C4: switch off what reports to or promotes Kun.
3. D: the words, by the method chosen.
4. Baseline: all checks pass, the app runs on the Mac Mini, connects to the work computers, and survives one trial upstream sync.
5. B6 and B7: the lower-urgency decisions.
   A10 and G are decided; A10's change lands before step 4 connects the work computers.
6. I: only if phones are reopened.


## §08 · Interface map: logic to keep, visuals to replace

Status: **Reference** (mapped from Infinitary stable v0.8.16 source, 2026-12-08) · Paths are relative to `src/renderer/src/` unless they start with `src/`.

A full visual redesign that keeps all behavior is realistic.
About 40% of the desktop interface code is pure logic to keep, and the avatar is a clean swap.
The hard part is the settings screens, where data loading and drawing share files.

### Size of each layer

| Layer | Files | Lines | Verdict |
| --- | --- | --- | --- |
| Design tokens and global stylesheet | 6 + 1 | ~600 | Replace first |
| Components that never call the core directly | 164 | 47,500 | Replace freely |
| Components that call the core themselves | 103 | 42,500 | Untangle, then replace |
| Logic files (`.ts`, no drawing) | 328 | 61,200 | Keep |
| Stylesheets (`.css`) | 52 | 12,700 | Replace |
| Bridge (`window.infinitary`, `src/preload/`) and core (`src/core/`, `src/main/`) | — | — | Keep, untouched |

Tests excluded.

### Keep: the logic layer

| What | Where |
| --- | --- |
| Window state (view, cards, busy, crew, first run, sign-ins) | `app/store.ts` |
| Bridge to every core action | `window.infinitary` from `src/preload/` |
| Card and stack rules | `app/stack.ts`, `stackActions.ts`, `cardActions.ts`, `cardDrafts.ts`, `savedCardAnswers.ts`, `cardStage.ts` |
| Message box rules | `app/composer.ts`, `dictationField.ts`, `draftSync.ts`, `takeBack.ts`, `unsentWords.ts` |
| Keyboard and command search | `app/heldKeys.ts`, `keyHints.ts`, `shellCommands.ts`, `commandRows.ts`, `design/core/*Keys.ts` |
| Preferences (theme, fonts, language, layout) | `app/preferences.ts`, `colorTheme.ts`, `fonts.ts`, `language.ts`, `appearance.ts` |
| Voice, file drops, ambient music | `voice/`, `attachments/`, `ambient/` (all but `AmbientSoundControl.tsx`) |
| Panel system and sandboxed frames | `plugins/` (`.ts`), `frameRealm/` |
| Avatar behavior | `character/machine.ts`, `motion.ts`, `requests.ts`, `emoteSignal.ts`, `crew/crewSignal.ts`, `crew/useCrewBoard.ts`, `crew/crewGroups.ts` |
| Words and settings row rules (also run on the phone) | `settings/*Words.ts`, `accountRows.ts`, `projectGroups.ts`, `settings/useSettingSave.ts`, `src/shared/*Words.ts` |

### Replace: the visual layer (cheapest first)

| What | Where |
| --- | --- |
| Design tokens | `design/tokens/` and `.claude/skills/infinitary-design/tokens/`. The theme system turns 6 colors into every color in the app. |
| Global stylesheet | `design/styles.css` |
| Design-system parts (44) | `design/core/`, `design/cards/`, `design/voice/VoiceInput.tsx` |
| Window layout | `app/App.tsx` (keep its Escape-key rules), `TopBar.tsx`, `HomeScreen.tsx`, `HomeMate.tsx`, `StageGreeting.tsx`, `LastTurn.tsx`, `NoticeStrip.tsx` |
| Card stage | `app/stage/` (CardLayer, StackedCard, CardList, CardEdges, EntrySurface) |
| Avatar drawing | `character/firstmatePainter.ts`, `face.ts`, `glow.ts`, `crystal.ts`, `cinch.ts`, `galaxy.ts`, `saturn.ts`, `meteors.ts`, `sky.ts` and other effect files |
| Crew orbit drawing | `character/crew/CrewOrbit.tsx`, `orbit.ts`, `orbitPaths.ts`, `sceneCamera.ts`, `satellites.ts`, `.css` files |
| Side panels | `src/panels/now`, `activity`, `automation`, `knowledge` |
| Card overlay | `overlay/` |
| Inside of every card | `plugins/frames/frameStylesheet.ts` |

### Untangle: logic mixed into drawing

| Area | Files calling the core | Worst files |
| --- | --- | --- |
| Settings | 55 | `SubscriptionsTab.tsx`, `DevicesTab.tsx`, `IntegrationsTab.tsx`, `GeneralTab.tsx`, `ProjectsTab.tsx` |
| Cards | 17 | `TaskBrowserView.tsx`, `CrewmateView.tsx` |
| Window | 13 | notices, update indicator, first-run gate |
| Accounts | 7 | `CustomApiConnections.tsx` |
| Devices | 4 | `JoinAnotherMac.tsx` |
| Other | 7 | `personal/`, `overlay/`, two `design/` parts |

Method, without editing Kun's files:

1. Copy the component's calls to the core into a new hook of Encephalon's own (what it loads, listens for, and what each button calls).
2. Draw the new screen from that hook, reusing Kun's `*Words.ts` and row files.
3. Leave the original component in the tree, unused, so upstream changes merge cleanly.
4. On each upstream merge, diff the originals that were replaced and carry any new calls into Encephalon's hooks (the update factory does this, see 04).

### The avatar and crew orbit

One component draws the avatar, `character/Firstmate.tsx`, mounted once in `app/HomeMate.tsx`.
A new figure that takes the same inputs and drains the same signals replaces it with no other change.

| Input | Meaning |
| --- | --- |
| `listening` | The captain is speaking or typing |
| `busy` | The first mate's turn is running |
| `folding`, `foldStarts` | The first mate is shortening its conversation |
| `crystalActive` | It is asking a stronger model |
| `hidden` | Cards cover it; idle fidgets wait |
| `submitSignal` | Goes up with each message sent |
| `kick`, `level` | Keystrokes and voice level |
| `size`, `theme`, `followPointer` | Size, colors, eyes follow the pointer |

Signals collected each frame (`character/emoteSignal.ts`, `flicker.ts`): emotes (greet, celebrate, ponder, confused, fidget, reply emotes), a pulse when an unseen card lands, send-off and return of a crewmate, a token flicker after each model request, a fidget when the last card is cleared.

Crew orbit (`character/crew/CrewOrbit.tsx`) is handed an orbit model, each crewmate's facts (task, status, activity, model), display names, the project in focus and a click handler.
Facts come from `crew/useCrewBoard.ts` (keep).

Rule to keep: light and motion report real state only, never invented activity.

### Cards

| Layer | Where | Change it? |
| --- | --- | --- |
| Frame around a card (title, chip, buttons, pager, motion) | `design/cards/ResponseCard.tsx`, `CardStack.tsx`, `app/stage/` | Yes |
| Inside of a card (model-written body in a sandboxed frame) | `plugins/frames/frameStylesheet.ts` plus injected tokens | Yes; reaches the phone when its card bundle is regenerated |
| What the first mate writes | `src/core/prompts/`, shape check in `src/core/pi/cardLint.ts` | Only if needed: core files, merge conflicts |

The three card kinds (decision, note, attention) are plugin entries in `plugins/builtin/manifest.ts`, the intended place to give each its own look.

### Phone apps

| Part | iPhone and iPad (shipped, ~81k lines Swift) | Android (early: 9 Kotlin files, no real screens) |
| --- | --- | --- |
| Colors, spacing, radii | Generated from desktop tokens (`scripts/generate-phone-theme.ts`) | Same |
| Inside a card | Web view bundle from desktop card code (`scripts/generate-phone-cards.ts`) | Same |
| Settings words and rules | Desktop rules bundled and run on the phone | Same |
| Layout, menus, card deck | Native SwiftUI, redesign by hand | Not built |
| Avatar and crew | Native (`Character*.swift`, `PhoneCharacter.swift`, `PhoneCrewScene.swift`, `PhoneCrewPainter.swift`), redraw by hand | Not built |

### Kun's checks that will push back on a redesign

| Check | What to do |
| --- | --- |
| Design lint (`eslint.adherence.config.mjs`, rules in the design skill folder) warns on raw colors, pixels, other fonts | Update the design skill; the lint reads its rules from there |
| 481 journey tests (`tests/e2e/`) and 236 window tests (`tests/browser/`) find elements by role, label and `data-*` | Keep the same roles, labels and `data-*` attributes on new elements |
| Translations (`scripts/raw-words.ts`): every word in the catalog, 12 languages | New words go in `src/shared/i18n/messages/` |
| Right-to-left styles (`scripts/logical-css.ts`) | Use start/end, not left/right |
| File size (`scripts/file-sizes.ts`): 2,000 lines max | Keep components small |
| Design skill (`.claude/skills/infinitary-design/`) read by every worker before interface work | Rewrite it as Encephalon's design system first |

### Order of work for the redesign

1. Fork and update pipeline (03, 04)
2. Write Encephalon's design system, replacing the design skill
3. Swap the tokens
4. Rebuild the design-system parts
5. New avatar, mounted in `HomeMate.tsx` in place of Kun's
6. Window layout
7. Card stage and card insides
8. Settings screens, one at a time, built beside the originals
9. iPhone app, if it should match

Each step leaves a working app.


## §09 · Design direction

Status: **Open**, not yet discussed in detail · Last updated: 2026-12-08

Agents: do not start visual redesign work until this file is marked Decided.

### What is known

- The redesign is drastic: Encephalon should feel like its own product, not a reskin of Infinitary.
- Areas to change: the central avatar and its animations, the orbiting crew rings and their labels, the overall layout, where the menu and buttons sit, the setup and sign-in screens, and how cards are presented.
- The captain is not a fan of the current card look and style, and wants the interface more presentable and cleaner.
- Behavior stays: menus do what they do today, the sign-in flow, the card system, cross-platform support.
- The avatar must keep reacting to the same real signals (see 08).

### Constraints from the code

- Cards stay card-shaped data from the core.
  Their frame, the inside stylesheet, their placement and their motion can all change.
- New colors and card styling reach the iPhone app by regenerating its theme and card bundle.
  A new layout or avatar needs separate Swift work.
- Kun's checks expect tokens, translations in 12 languages, right-to-left support and keyboard access for every feature.
  Decide which to keep.

### To decide

- [ ] Overall look and mood, with reference apps
- [ ] Color palette and typography
- [ ] The new avatar: concept, states, motion
- [ ] Crew orbit: keep the orbit idea, or show crew another way
- [ ] Layout: where the message box, menus, cards and side panels sit
- [ ] Card presentation
- [ ] Setup and sign-in screens
- [ ] The iPhone app is parked (12); revisit only if phones are reopened
- [ ] Whether to keep all 12 languages and right-to-left support

### Output when decided

A written design brief here, then a new design skill replacing `.claude/skills/infinitary-design/` (tokens, components, rules), so every worker and the design lint follow Encephalon's design.
