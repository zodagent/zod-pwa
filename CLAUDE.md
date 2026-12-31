# Instructions for AI agents working in this repo

Zod is a static web app (a PWA) that runs in the browser with **no server**. Do not add one back. What needs a computer (files, shell, controlling Chrome, scheduled routines, MCP) is the job of the daemon (`zodagent/zod-daemon`), and the Chrome extension is `zodagent/zod-browser-extension`; each is its own repository.

## Direction (set by the owner, 2026-12-29)

The PWA is only the UI/UX front end of the daemon. The daemon handles everything: the hub (the harness loop, the decision model's choices), chat sessions and runs, routines, settings, the person's model key, and **all storage**. The PWA syncs and shows what the daemon has; anything kept in the browser is a cache, never the source of truth. **The hub is to be written in Go, native in the daemon (owner's correction, 2026-12-30); Bun stays only as the runtime of routines.** Every MCP client benefits. Until the Go hub lands, the JS hub (`src/client/runtime/browser-hub/`, run by `src/client/runtime/hub-host/` as a Bun sidecar of the daemon) is the hub, and it is frozen: bug fixes only, and the contract it implements is `research/full-harness/HUB_HOST_CONTRACT.md` (the Go port implements that).

- **No daemon, no app.** With no daemon the PWA shows one "install the daemon" screen (plus cached chats already synced, read-only). No chat with a key in the browser, no demo mode. Treat daemon install, pairing, version skew and daemon-offline states as part of the first-run experience.
- **Do not grow the browser side.** `browser-hub/` is frozen: bug fixes only. Do not add browser-side storage, backup, export, persistence, or key handling. Put chat operations (replace-from, truncate, clear, archive, pin, rename, delete with a tombstone), run durability, key storage and approval descriptions in the daemon, and write them into `research/full-harness/HUB_HOST_CONTRACT.md` first.
- **Auto mode is YOLO on purpose.** Auto runs everything without asking, including secrets and destructive commands. Do not add safety asks to it. Make what it did visible and undoable instead (activity log, "what changed", copies of overwritten files), and make sure the mode switch really sets what its label says.
- **A third-party agent can do everything the person can.** An MCP client (Claude Code and the like) reaches the hub's routes (chats, settings, theme and wallpaper, library, routines, approvals, files) as the person's window does (the daemon tool `zod_hub`, and the admin token), and its runs have all of Zod's tools. Its session and client name are on every call, so what it did is on its own record. Auto mode is a setting like any other.
- **Bring your own model.** Whoever uses Zod brings their own LLM: a Zod user gets their configured model, a third-party agent using the daemon over MCP uses its own. The daemon supplies the decision models and the tools; the caller's model writes words and tool arguments.
- **No new hub-only features.** Do not add features that live only in `browser-hub/` (harness, decide) unless the owner asked for them. Keep new logic host-agnostic (see `research/full-harness/HUB_HOST_CONTRACT.md`), and say in the commit message which hub files you touched so the change can be ported.
- **Measure before you claim.** Measure cost per task before claiming any saving. The delegation lab (`buildScripts/delegation-lab.mjs`, `research/full-harness/DELEGATION_MEASURED.md`) shows where delegation saves and where it does not; savings come from the decision model choosing steps, and only where its arguments can be read off the request.
- **The PWA still has no server of its own.** The first paragraph stands for this repo: do not add one here; the daemon is the server.

## Shipping

Push to `main`. The `pages` workflow builds `dist/` and publishes it to GitHub Pages; the `ci` workflow runs the checks. `bun run release` (or `release minor`, `release major`) does the whole release: version, changelog, checks, commit, tag, push and GitHub release, with the `gh` CLI's login; `bun run release:all` releases the daemon in `../zod-daemon` first. Commit first. The changelog lists the commits' first lines, unless you wrote a `## [Unreleased]` section. There is no installer. Users get a new version the next time they open the page (the page offers "Update now" when a newer one is out).

## Checks (run them while working)

`bunx biome ci --diagnostic-level=error`, `bun run check:size` (files over 600 lines may not grow), `bun run check:safety` (lint debt, leaks and unsafe patterns may not grow; `-- --update` only after a real clean-up), `bun run check:types`, `bun run knip`, `bun run test`, `bun run build`, then `bun run check:boot` (opens the built page in headless Chrome; fails if it throws or the splash never clears). `bun run check:screens` (after the build: opens every screen the chat can open, by typing its name, in headless Chrome; fails on a page error, a blank canvas or a screen slower than 5 s; screenshots go to a temp folder, look at them; it cannot see text overflowing a card). `bun run check` runs all of them but the build, the boot check and the screens check.

## How the app works today (transitional: the daemon is replacing this)

This section describes the browser hub as it is now, until the daemon hub lands and this code is deleted. `src/client/runtime/browser-hub/` answers the page's own `/api/...` calls and the chat socket from inside the browser: the one files API (`/api/files/...`) kept in IndexedDB, settings, the model list from the person's provider, and a chat run that streams from that provider. It starts when no Zod server answers (always on `*.github.io`, with `?hub=browser`; never with `?hub=server`). Endpoints it cannot serve answer "not available in the browser version".

**There is no System 3.** The agent is a decision harness: the decision model (System 1) chooses each step and the LLM (System 2) writes only the words and arguments it cannot read. The small learned controllers (blind, strategic, always-on, replay, render, steering, habits, decision notes) were removed on 2026-12-30; they live in git history.

Keep secrets (the model key) out of the files API: they go to local storage only. Never log a key.

## Verifying a change

Build, serve (`bun run serve`) and open the page in a real browser. The page is one WebGL canvas, so check behaviour through the hub (`window.__zodBrowserHub`) or by eye in a real Chrome. Use a mock OpenAI-compatible server for chat tests; do not make live model calls.

## Style

Plain ES modules, no framework. Commit messages: a clear first line, then what changed, how it was checked and what was not verified.
