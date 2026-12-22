# Releasing Zod

## The one command

```bash
bun run ship patch "what changed, in a sentence | a second bullet if needed"      # a content update: the usual case
bun run ship minor "..." --shell                                                   # a full release: the native shell changed
bun run ship patch "..." --dry                                                     # show the version, files and commit message; change nothing
bun run ship --publish-only [--shell]                                              # a run stopped after the commit: push that version and publish it
bun run ship --build-shell                                                         # on a Mac or a Windows computer (or Linux): bring in the pushed version and add THIS system's app to the release
bun run ship --status                                                              # which systems the current version's release has
```

`ship` does the whole job and stops at the first problem, before anything is changed or published:

1. runs the checks (Biome, file-size, leak and security and type ratchets, the unit tests);
2. bumps the version (`package.json`; for `--shell` also `electrobun.config.ts` and `contentShellMin`);
3. writes the [[CHANGELOG]] section from your summary (it is the release notes **and** the text on the in-app update card);
4. commits everything with a detailed message (what changed, the files, how it ships, what was checked), rebases on GitHub and pushes;
5. publishes: a content update (below), or for `--shell` the Linux app and the content update from this machine (nothing is built or tagged on GitHub);
6. checks that GitHub is serving the new version to apps (its cache can take a few minutes).

Run it on the **Linux release machine** (it has the signing and encryption keys in `~/.zod`). Nothing else has to be built or run on a Mac or a Windows computer.

## How the build system works

An installed Zod is two layers:

| Layer | What it is | Built | Changes |
|---|---|---|---|
| **Shell** | the native part: launcher, window, tray, Bun, Chromium, the installer | once per system, on a computer of that system, with `bun run release` (Linux here; a Mac and a Windows computer for theirs) | rarely |
| **Content** | everything people use: the server code, the screens, the wallpapers (the same on every system) | by `bun run ship`, on the Linux machine only | every change |

* The shell's entry point (`src/server/shell.js`) starts the newest **verified content** on the computer, or the code it shipped with when there is none.
* A content update is one file, `zod-content.bin`, plus `zod-content.json` (version, the oldest shell it runs on, SHA-256, Ed25519 signature), published to the rolling `content` release of `zodagent/zod-releases`. It is **never marked "latest"**, so the website downloads and the installer updates keep reading the versioned releases.
* The archive is **encrypted** (AES-256-GCM) and its code minified, so the public repo holds nothing readable; an app trusts it only if the **signature** matches the release key (the public half is in `src/server/desktop/content-key.js`). Keys: `~/.zod/content-signing.pem` and `~/.zod/content-encryption.key`. Back them up: without them no new content can be signed.
* Installed apps check on start and every 30 minutes. A newer content version is downloaded, verified and unpacked into `~/.zodagent/content/versions/<version>`, and the app **restarts itself into it once no chat is answering and no routine is running** (the card shows "Installing the update" first; `ZOD_NO_AUTO_RESTART=1` leaves it to the person).
* GitHub's download cache can keep serving the previous manifest for minutes, so apps always ask for it with a changing query (`?t=<time>`); `ship` checks the same way before it says "apps will find" the new version. Never read the manifest at its plain URL.
* Content must be **newer than the shell** to run, so every content release needs a higher version than the installed shell; an app that reinstalls the same number sees "nothing newer".
* Content that needs a newer shell than the one installed is not run: that app gets the full installer update instead (`contentShellMin` in `package.json` is the oldest shell the code runs on). Raise it with `--shell` when the code starts to need something new from the native side (an Electrobun upgrade, the tray, icons, the installer, a new native call).
* Content that does not come up twice in a row is marked bad and the previous (or the shipped) code runs again; a damaged copy is downloaded again.
* One copy of Zod runs on a computer at a time: starting it again brings the running one forward (`src/server/desktop/single-instance.js`). The Windows installer reuses one install folder, the Mac app is one `Zod Agent.app`.

Which command: changed a screen, a tool, the server, a setting, a wallpaper → `bun run ship patch "..."`. Changed Electrobun, `electrobun.config.ts`, the tray, icons or the installer → `bun run ship minor "..." --shell`.

## The data (there are no migrations)

* Zod keeps plain files under one data folder: `workspace/` and `state/` (taken by a backup), `private/` (keys, tokens, approvals: never backed up). Nothing is versioned or migrated: a build reads what it writes, and a change of layout is a breaking change the owner carries over once with a throwaway script (dry run first, never deleting the old files).
* A new build must still read the files the last one wrote, or say so in its notes; a file it does not know is left alone.

## Where things are built, and why (read this before touching CI)

* **Nothing is built on GitHub.** We are on a free GitHub plan: a private repo gets a small monthly allowance of Actions minutes (a macOS minute counts ten, a Windows minute two), and a five-system build on every push used it up (GitHub then refuses to start any job: "recent account payments have failed or your spending limit needs to be increased"). So `ci.yml` is one small Linux job (checks, unit tests, web build, `check:release`, `content:check`); the real-Chrome e2e suite runs on pull requests and by hand; doc-only changes start nothing.
* **Content is built on the Linux machine only.** It is the same on every system, so one build serves Windows, macOS and Linux. This is what almost every release is.
* **The native shell cannot be built from Linux for another system.** Electrobun 1.18 builds for the computer it runs on (no cross-target option), and the Mac and Windows steps (code signing, the `.dmg`, the Inno Setup installer) need macOS or Windows tools. That is why the shell is built **once per system and rarely**. When it must change: `bun run ship minor "..." --shell` here (Linux and the content), then on a Mac and on a Windows computer `git pull && bun run release` (each adds its system to the same release). A Linux arm64 build likewise needs an arm64 Linux computer.
* **GitHub's builders are the fallback, by hand.** `.github/workflows/release.yml` only runs from Actions > release > Run workflow (pick the tag). It refuses any tag that is not a real shell release (`contentShellMin` must equal the tag), so a stray `v*` tag can no longer start a build. A release costs roughly 150 Actions minutes, so use it only when no Mac or Windows computer is at hand.
* **Why the rules in `check:release` exist:** the changelog section is the update card text, so every version needs one; the shell version (`electrobun.config.ts`) and `contentShellMin` move only together, in a `--shell` release, so a content release can never claim a shell it does not need; and the content key file must always carry the public key and the sealed archive key or no app can verify an update.

---

## By hand (what `ship` runs for you)

One version, one release on the public builds repo ([zodagent/zod-releases](https://github.com/zodagent/zod-releases)), with an app for each system. **Each person builds the app for the system they are on, with one command.** Installed apps check that repo when they start and update themselves.

| Who | Builds | Needs |
|---|---|---|
| Linux machine | Linux app | the setup below |
| a Mac | Mac app (Apple Silicon or Intel, whichever the Mac is) | the setup below |
| Windows machine | Windows app | the setup below |

## One-time setup (each person, each machine)

1. Install [Bun](https://bun.sh), [Git](https://git-scm.com) and the [GitHub CLI](https://cli.github.com).
2. `gh auth login` (GitHub.com). The account needs write access to `zodagent/zod-releases`; ask the team lead.
3. `git clone https://github.com/zodagent/zodagent` and `cd` into it.

## Every release

The team lead picks the version: bump `version` in `package.json` (and `electrobun.config.ts`), add a `## [x.y.z] — date` section to [[CHANGELOG]], commit and push. That section becomes the release notes on GitHub, and the website's changelog shows them live. Then **everyone, on their own system**:

```bash
git pull
bun run release
```

That is the whole job. It checks everything first, builds, and publishes this system's app into the release for that version. If something is missing it stops in seconds and says what to do. When it finishes it lists which systems the release has so far:

```
This release now has:
   [x] Linux x64
   [x] macOS Apple Silicon
   [ ] Windows x64
```

Run order does not matter, and running it again on the same system just replaces that system's files.

## Content updates by hand

`bun run content:release` builds and publishes only the content (version and changelog already bumped, checkout clean and pushed). `bun run ship` is that plus the version, changelog, commit and push.

## What it checks (and why it stops)

| Check | If it fails |
|---|---|
| git, `gh` installed; `gh` logged in | install it / `gh auth login` |
| your account can publish to `zodagent/zod-releases` | ask for write access |
| no uncommitted changes, nothing unpushed, not behind GitHub | commit, push or `git pull`: every system must build the same code |
| `bun install` and the unit tests pass | fix them; nothing is published from a red build |

Flags: `bun run release:dry` builds and prints what would be published without publishing (no GitHub write access needed). `--allow-dirty` and `--skip-tests` exist for trying things out; never use them for a real release.

## On a Mac

The build is signed ad hoc unless a Developer ID certificate is set up (see `buildScripts/sign.js`). An unsigned app shows a Gatekeeper warning on first open; the first-install file is `ZodAgent.dmg`.

## Where the website looks

The download page on the website ([zod-website](https://github.com/zodagent/zod-website), `/resources/download`) reads the latest release from `zodagent/zod-releases` and shows one card per system: the branded installer (Windows `.exe`, Mac `.dmg`, Linux installer `.tar.gz`) when it is attached, "Coming soon" until then. Nothing on the website needs changing for a release: each system appears when its person runs `bun run release`.

## Building one system by hand

```bash
bun run build:win     # Windows: the app, Electrobun's first-install zip, and the setup wizard (needs Inno Setup)
bun run build:mac     # macOS: the app (signed ad hoc unless APPLE_SIGN_IDENTITY is set) and the disk image (brew install create-dmg)
bun run build:linux   # Linux: the app and the installer archive
```

Each system's steps are in `buildScripts/platform/<system>.mjs`; `bun run release` runs the same file for the system it is on and then publishes.

## Where things land

Each release (`v<version>`) holds, per system: the update manifest (`stable-<os>-<arch>-update.json`), the full build an installed app downloads, a small patch from the previous version, and the first-install files:

| System | First install | What it does |
|---|---|---|
| Windows | `ZodAgent-Setup-<version>.exe` (fallback: `stable-win-x64-ZodAgent-Setup.zip`) | a setup wizard that installs the app where its updater keeps it |
| macOS | `ZodAgent-macos-arm64.dmg`, `ZodAgent-macos-x64.dmg` (`ZodAgent.dmg` is the Apple Silicon one) | drag the app to Applications |
| Linux | `zod-agent-linux-x64-installer.tar.gz`, `zod-agent-linux-arm64-installer.tar.gz` | unpack and run `./install.sh` |

plus `version.json`.
