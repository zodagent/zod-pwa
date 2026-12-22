# Zod

Zod is one self-describing object that an AI can read, call and extend, with a small desktop and browser app drawn on one
three.js canvas to use it.

- **The object** (`src/zod/`): `zod.capabilities` are what it can do, `zod.state` what it remembers, `zod.code` the programs it
  has written (extensions), `zod.agents` and `zod.vaults` more objects like itself. `zod.outline(path, { depth })` shows it
  in a few lines however big it grows; `inspect` and `source` go deeper. Permissions are enforced by the host, never by the model.
- **Vaults**: `zod.vaults.<name>` is a full Zod object of its own (state, code, agents). The vault screens and API were removed from the app (2026-12-14, folders only); the internals remain for tests.
- **Extensions**: one small sandboxed program each, registered as `code.<id>`; you allow or block each call.
- **The decision model**: a model on the Decisions API (e.g. `typesafe/jev-1.16`) decides each step from a closed list; the engine (`src/engine/`) runs it and a writer model only writes words and programs. It also composes forms, data views and dashboards that the chat draws and takes input in (`src/shared/ui-spec.js`; try `/demo jev`). Details: [[CONTRACT]].
- **The app**: one canvas (`src/client/three/`), a Bun server (`src/server/`), data as plain files on this computer.

## Run

```bash
bun install
bun run build
bun run dev:browser   # the server in a browser tab, http://127.0.0.1:8790
bun run dev           # the desktop app (Electrobun)
```

## Check

```bash
bun run check         # biome, safety, size, types, knip
bun run test:unit     # unit tests
bun run test:e2e      # opens every page in real Chrome (set CHROME_PATH if it is not found)
```

## Where things are

```
src/zod/                the object: index.js (core), vaults.js, registry.js (capabilities), prompt.js, sandbox.js, host.js
src/server/             main.js (desktop), browser-server.js, hub/ (the one Bun.serve, and files-api.js: GET/PUT/DELETE /api/files/<path>),
                        agent/ (the agent loop), capability/ (the kernel), schedules/ (routines), connectors/ (MCP),
                        backup/, core/ (files, workspace), desktop/ (shell, updater)
src/shared/             what both sides import: capability kernel, pages, rows
src/client/three/       the canvas: boot.js, canvasApp.js (loads the parts in canvas/), zodLive.js (the server connection), zodFiles.js (reads the files)
src/client/runtime/     the page's connection to the server
installer/ buildScripts/ electrobun.config.ts   packaging and release
```

Folder guides: [[src/server/README]], [[src/client/README]], [[src/zod/README]]; the data folder's own READMEs are written on first run (`server/core/data-readmes.js`).

### Working in this repo, and why (people and AI agents: read this)

| Do | Why |
|---|---|
| Ship with `bun run ship patch "..."`; never hand-bump versions, tag, upload or `git push --tags` | One command keeps the version, the changelog (it is the update card text), the commit message and the published files in step. A hand-made `v*` tag once started an unplanned full release. |
| Every release gets a **higher** version than anything out | An installed app only updates to a version newer than the one it runs; a rebuild under the same number is invisible to it. |
| Most changes are **content** updates (`ship patch`); use `--shell` only when the native part changed (Electrobun, tray, icons, installer, a new native call) | The shell is built once per system. Content is the same everywhere, built once on Linux, and reaches every installed app by itself, so no one builds anything on a Mac or in Windows for a normal change. |
| Nothing is built on GitHub; do not add CI build jobs, matrices or tag triggers | We are on a free plan with a small Actions allowance. A five-system build on every push used it up and GitHub then refused to start any job. CI is one small Linux job; Mac and Windows shells are built on those computers (`bun run release`), because Electrobun builds only for the computer it runs on. |
| Keep the checks green: `bunx biome ci`, `bun run check:size`, `check:safety`, `check:types`, `check:release`, `knip`, `bun test tests/unit` (and `bun run test:e2e` for UI changes: it opens every page in real Chrome) | The ratchets only let debt shrink: big files may not grow, unpaired listeners and timers may not appear, lint warnings may not rise. `ship` runs them before anything is published. |
| Keep what Zod stores as small readable files (`workspace/`, `state/`), and every secret in the private config folder (`~/.config/zod`) | A person can open, edit and back up their data with any tool; the backup takes `workspace/` and `state/` whole and refuses a credential, so a key must never be in either. No database and no migration layer to get out of step with the code. |
| Never print or commit `~/.zod/content-signing.pem` or `content-encryption.key` | The signature is what stops a stolen GitHub token from pushing code to every user; the encryption keeps readable code out of the public releases repo. Back them up: without them no new content can be signed. |
| Throwaway servers go on ports 19000+ with `ZOD_DATA_DIR` in a temp folder | The real app and its vaults live on 8790-8999; a test that walks onto one of those ports writes to real data. |
| No live model calls to prove a fix: unit tests and the real-Chrome e2e suite instead | They cost money and prove less. |
| Write commit messages that say what changed, which files, how it was checked and what was **not** verified | The history is the project's memory; the next person (or agent) should not have to rediscover it. |

[[RELEASING]] explains the whole release system and where things are built. [[CLAUDE]] is the short rule sheet for agents.

#### Playbook: what to do when…

| Situation | Do this |
|---|---|
| You changed app code, screens, server, tools or wallpapers | `bun run ship patch "what changed \| another bullet"`. It checks, bumps, writes the changelog, commits, pushes, builds the signed + encrypted content and publishes it. Installed apps on every system update and restart themselves. |
| You changed Electrobun, `electrobun.config.ts`, the tray, icons, the installer or added a native call | `bun run ship minor "..." --shell` (Linux app + content from here), then on a **Mac** and a **Windows** computer (and an arm64 Linux one if needed): `git pull && bun run release`. Electrobun builds only for the computer it runs on, so these cannot be built from Linux. Last resort: Actions > release > Run workflow (costs about 150 minutes of the free allowance). |
| You changed only docs, tests or tooling (no app behaviour) | `bun run push:all "detailed message"`. No version bump and no release: a release would restart every installed app for nothing. |
| The user says "release", "ship" or "push all" | Ship if the app changed; `push:all` if not. Say which you chose. Never release without the user asking. |
| "The app did not update" | Check in order: (1) is the published version higher than the one running? `curl -s http://127.0.0.1:8790/api/updater/status` shows `current`; (2) does `https://github.com/zodagent/zod-releases/releases/download/content/zod-content.json?t=1` show the new version (always with a changing `?t=`: GitHub's cache serves stale copies of the plain URL for minutes)? (3) is `contentShellMin` newer than the installed shell (that app needs the full installer update)? (4) is the version in `~/.zodagent/content/state.json` under `bad` (it failed to start twice)? (5) is a chat or routine running (the restart waits until nothing is running)? (6) is `ZOD_NO_UPDATE`, `ZOD_NO_CONTENT` or `ZOD_NO_AUTO_RESTART` set? |
| CI shows red with jobs that have **0 steps** | Not a code failure: GitHub refuses to start jobs when the account's payments failed or the spending limit is reached (Settings > Billing & plans). Do not "fix" the workflows for it. |
| A `v*` tag appears on GitHub that `ship --shell` did not make | Do not push more tags. Tell the user; deleting a tag or a release is theirs to approve. |
| You need to prove an update really works | Use the isolated copy below. Never test on the user's own running app or its ports. |

#### Testing an update for real (isolated copy)

1. Copy the installed app folder (`~/.local/share/dev.zodagent.app/stable/app`) to a scratch folder and run its `bin/launcher` with `HOME=<scratch>/home`, so it has its own data, lock and ports.
2. Serve a folder with `python3 -m http.server 19500` and start the app with `ZOD_CONTENT_BASE=http://127.0.0.1:19500/`.
3. Build a newer content locally (temporarily set `package.json` to the next version, `bun run content:build`, then `git checkout package.json`; nothing is published) and copy `artifacts/zod-content.json` and `.bin` into the served folder **after** the app has started but **before** its 20-second background check.
4. Watch `/api/updater/status`: `idle` > `updated` (downloaded) > `installing` (the card notice) > a new process on the new version. Stop the test app by explicit PID and delete the scratch folder.
The same check against the real release: restart the app once; its launch-time check finds, installs and restarts into the newest content with nothing else done.

#### The pieces (where to look)

| File | What it does |
|---|---|
| `buildScripts/ship.mjs` | the one command: checks, version, changelog, commit, push, publish, verify |
| `buildScripts/build-content.mjs` | builds the content archive: server bundle (minified), workers, UI, bridge; encrypts and signs it (`--check` builds without keys, for CI) |
| `buildScripts/release.js` | publishes: this system's app to the versioned release, or `--content-only` to the rolling `content` release |
| `buildScripts/check-release.mjs` | the release rules (changelog section, shell version equals `contentShellMin`, key file) |
| `buildScripts/push-all.mjs` | commit + push; never pushes `v*` tags |
| `src/server/shell.js` | the first code the installed app runs: single-instance lock, then the newest verified content or the shipped code |
| `src/server/desktop/content.js` | the trust rules: signature, hash, decryption, version/shell rules, install, give up on content that fails to start twice |
| `src/server/desktop/content-updater.js` | finds and downloads content (always cache-busted), and starts the app again (`relaunch`) |
| `src/server/desktop/updater.js` | the in-app updater: checks at launch and every 30 minutes, "Update installed" and "Restart now", restarts by itself when nothing is running |
| `src/server/core/files.js`, `settings.js`, `data-root.js` | plain files written whole and the lock for a write that reads first; `workspace/settings.json` and the private config folder; where the data folder is |
| `src/server/desktop/single-instance.js` | one copy of Zod at a time; a second start brings the first forward |
| `src/server/hub/app-window.js` | the app/browser toggle and the quick menu's Refresh (restart the whole app) |
| `src/server/hub/activity.js` | what a restart would cut off (runs the server started itself) |
| `~/.zod/content-signing.pem`, `~/.zod/content-encryption.key` | the release keys, on the Linux release machine only |

#### Pitfalls we already hit (so you do not)

* `bunx electrobun <anything>`, even `build --help`, **runs a dev build**: it re-creates `build/dev-linux-x64` and a `ZodAgent-dev.desktop` launcher in `~/.local/share/applications`. Do not run the Electrobun CLI to explore; read `node_modules/electrobun/src/cli/index.ts`.
* `pgrep -f '<pattern>' | xargs kill` can match **your own shell** (the pattern is in its command line) and kill it (exit 144). List PIDs first, kill by explicit PID, or build the pattern so it cannot match itself (`'[b]un'`).
* Capturing the output of `biome ci` (hundreds of warnings) with a small buffer makes the command look failed; use `--diagnostic-level=error` and a large `maxBuffer`.
* A release that reuses a version number is invisible to installed apps (and `ship` always bumps for that reason).


Tests use their own temporary databases; the guard refuses the real one.


Also: [[SECURITY]], [[CONTRIBUTING]], [[CODE_OF_CONDUCT]], [[CHANGELOG]], [[CONTRACT]].

## License

Public, but **not open source**: all rights reserved. You can read the code; you may not copy, change, redistribute or build a product from it without written permission. See [LICENSE](LICENSE).

## The three repositories

| Repository | What it is | License |
|---|---|---|
| **zod-pwa** (this one) | the Zod app: the PWA, its server and the desktop shell | all rights reserved (source-available) |
| [zod-browser-extension](https://github.com/zodagent/zod-browser-extension) | the Chrome extension: the agent's hands in your browser; included here as the `extension/` submodule | MIT |
| [zod-daemon](https://github.com/zodagent/zod-daemon) | a small Go program: browser tools, MCP, a command line, Docker | MIT |

Clone with `git clone --recurse-submodules` (or run `git submodule update --init`).
