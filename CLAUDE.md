# Instructions for AI agents working in this repo

Zod is a static web app (a PWA) that runs in the browser with **no server**. Do not add one back. What needs a computer (files, shell, controlling Chrome, scheduled routines, MCP) is the job of the daemon (`zodagent/zod-daemon`), and the Chrome extension is `zodagent/zod-browser-extension`; each is its own repository.

## Shipping

Push to `main`. The `pages` workflow builds `dist/` and publishes it to GitHub Pages; the `ci` workflow runs the checks. There is no version bump, no installer and no release step. Users get a new version the next time they open the page (the page offers "Update now" when a newer one is out).

## Checks (run them while working)

`bunx biome ci --diagnostic-level=error`, `bun run check:size` (files over 600 lines may not grow), `bun run check:safety` (lint debt, leaks and unsafe patterns may not grow; `-- --update` only after a real clean-up), `bun run check:types`, `bun run knip`, `bun run test`, `bun run build`, then `bun run check:boot` (opens the built page in headless Chrome; fails if it throws or the splash never clears). `bun run check` runs all of them but the build and the boot check.

## How the app works without a server

`src/client/runtime/browser-hub/` answers the page's own `/api/...` calls and the chat socket from inside the browser: the one files API (`/api/files/...`) kept in IndexedDB, settings, the model list from the person's provider, and a chat run that streams from that provider. It starts when no Zod server answers (always on `*.github.io`, with `?hub=browser`; never with `?hub=server`). Endpoints it cannot serve answer "not available in the browser version".

**The blind controller model** is not part of this repository's build: it lives in `zodagent/zod-blind-controller` and is downloaded as a *model pack* (data, never code; spec `MODEL_PACK.md` there) only when the person switches on the `blindShadow` setting or presses Download in Settings > Decision notes (`browser-hub/model-pack.js`, route `/api/blind-model`). It is size-capped, hash-checked, validated against this app's own protocol (`micro/blind/pack.js`) and self-tested before it is kept (in the files API under `cache/models/`), and it only ever runs in shadow: the policy host records what it would have ordered (`traces` kind `blind`) and nothing acts on it. Never make it act without the gates on the real harness; the pack itself says it is `shadow-only`.

Keep secrets (the model key) out of the files API: they go to local storage only. Never log a key.

## Verifying a change

Build, serve (`bun run serve`) and open the page in a real browser. The page is one WebGL canvas, so check behaviour through the hub (`window.__zodBrowserHub`) or by eye in a real Chrome. Use a mock OpenAI-compatible server for chat tests; do not make live model calls.

## Style

Plain ES modules, no framework. Commit messages: a clear first line, then what changed, how it was checked and what was not verified.
