# Instructions for AI agents working in this repo

Zod is a static web app (a PWA) that runs in the browser with **no server**. Do not add one back. What needs a computer (files, shell, controlling Chrome, scheduled routines, MCP) is the job of the daemon (`zodagent/zod-daemon`), and the Chrome extension is `zodagent/zod-browser-extension`; each is its own repository.

## Direction (set by the owner, 2026-12-29)

The PWA is only the UI/UX front end of the daemon. The daemon handles everything: the hub (the harness loop, the System 1 and System 3 decisions), chat sessions and runs, routines, settings, the person's model key, and **all storage**. The PWA syncs and shows what the daemon has; anything kept in the browser is a cache, never the source of truth. The hub is moving into the daemon, probably as a Bun sidecar that the installer brings itself, so every MCP client benefits. The move is in progress: until it lands, `src/client/runtime/browser-hub/` is still the hub in this repo.

- **No daemon, no app.** With no daemon the PWA shows one "install the daemon" screen (plus cached chats already synced, read-only). No chat with a key in the browser, no demo mode. Treat daemon install, pairing, version skew and daemon-offline states as part of the first-run experience.
- **Do not grow the browser side.** `browser-hub/` is frozen: bug fixes only. Do not add browser-side storage, backup, export, persistence, or key handling. Put chat operations (replace-from, truncate, clear, archive, pin, rename, delete with a tombstone), run durability, key storage and approval descriptions in the daemon, and write them into `research/full-harness/HUB_HOST_CONTRACT.md` first.
- **Auto mode is YOLO on purpose.** Auto runs everything without asking, including secrets and destructive commands. Do not add safety asks to it. Make what it did visible and undoable instead (activity log, "what changed", copies of overwritten files), and make sure the mode switch really sets what its label says.
- **Bring your own model.** Whoever uses Zod brings their own LLM: a Zod user gets their configured model, a third-party agent using the daemon over MCP uses its own. The daemon supplies the decision models and the tools; the caller's model writes words and tool arguments.
- **No new hub-only features.** Do not add features that live only in `browser-hub/` (harness, decide, policy-host) unless the owner asked for them. Keep new logic host-agnostic (see `research/full-harness/HUB_HOST_CONTRACT.md`), and say in the commit message which hub files you touched so the change can be ported.
- **Measure before you claim.** Measure cost per task before claiming any saving. The game tests (`research/real-game/`, `research/real-session/`) show that step-level control buys accuracy, not fewer calls; savings come from delegation, replay and cache.
- **The PWA still has no server of its own.** The first paragraph stands for this repo: do not add one here; the daemon is the server.

## Shipping

Push to `main`. The `pages` workflow builds `dist/` and publishes it to GitHub Pages; the `ci` workflow runs the checks. There is no version bump, no installer and no release step. Users get a new version the next time they open the page (the page offers "Update now" when a newer one is out).

## Checks (run them while working)

`bunx biome ci --diagnostic-level=error`, `bun run check:size` (files over 600 lines may not grow), `bun run check:safety` (lint debt, leaks and unsafe patterns may not grow; `-- --update` only after a real clean-up), `bun run check:types`, `bun run knip`, `bun run test`, `bun run build`, then `bun run check:boot` (opens the built page in headless Chrome; fails if it throws or the splash never clears). `bun run check:screens` (after the build: opens every screen the chat can open, by typing its name, in headless Chrome; fails on a page error, a blank canvas or a screen slower than 5 s; screenshots go to a temp folder, look at them; it cannot see text overflowing a card). `bun run check` runs all of them but the build, the boot check and the screens check.

## How the app works today (transitional: the daemon is replacing this)

This section describes the browser hub as it is now, until the daemon hub lands and this code is deleted. `src/client/runtime/browser-hub/` answers the page's own `/api/...` calls and the chat socket from inside the browser: the one files API (`/api/files/...`) kept in IndexedDB, settings, the model list from the person's provider, and a chat run that streams from that provider. It starts when no Zod server answers (always on `*.github.io`, with `?hub=browser`; never with `?hub=server`). Endpoints it cannot serve answer "not available in the browser version".

**The blind controller model** is not part of this repository's build: it lives in `zodagent/zod-blind-controller` and is downloaded as a *model pack* (data, never code; spec `MODEL_PACK.md` there) only when the person switches on the `blindShadow` setting or presses Download in Settings > Decision notes (`browser-hub/model-pack.js`, route `/api/blind-model`). It is size-capped, hash-checked, validated against this app's own protocol (`micro/blind/pack.js`) and self-tested before it is kept (in the files API under `cache/models/`), and it only ever runs in shadow: the policy host records what it would have ordered (`traces` kind `blind`) and nothing acts on it. Never make it act without the gates on the real harness; the pack itself says it is `shadow-only`.

Keep secrets (the model key) out of the files API: they go to local storage only. Never log a key.

## Verifying a change

Build, serve (`bun run serve`) and open the page in a real browser. The page is one WebGL canvas, so check behaviour through the hub (`window.__zodBrowserHub`) or by eye in a real Chrome. Use a mock OpenAI-compatible server for chat tests; do not make live model calls.

## Style

Plain ES modules, no framework. Commit messages: a clear first line, then what changed, how it was checked and what was not verified.
