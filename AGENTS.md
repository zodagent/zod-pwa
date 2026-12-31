# Instructions for AI agents working in this repo

Zod is a static web app (a PWA) that runs in the browser with **no server**. Do not add one back. What needs a computer (files, shell, controlling Chrome, scheduled routines, MCP) is the job of the daemon (`zodagent/zod-daemon`), and the Chrome extension is `zodagent/zod-browser-extension`; each is its own repository.

## Shipping

Push to `main`. The `pages` workflow builds `dist/` and publishes it to GitHub Pages; the `ci` workflow runs the checks. `bun run release` (or `release minor`, `release major`) does the whole release: version, changelog, checks, commit, tag, push and GitHub release, with the `gh` CLI's login; `bun run release:all` releases the daemon in `../zod-daemon` first. Commit first. The changelog lists the commits' first lines, unless you wrote a `## [Unreleased]` section. There is no installer. Users get a new version the next time they open the page (the page offers "Update now" when a newer one is out).

## Checks (run them while working)

`bunx biome ci --diagnostic-level=error`, `bun run check:size` (files over 600 lines may not grow), `bun run check:safety` (lint debt, leaks and unsafe patterns may not grow; `-- --update` only after a real clean-up), `bun run check:types`, `bun run knip`, `bun run test`, `bun run build`. `bun run check` runs all of them but the build.

## How the app works without a server

`src/client/runtime/browser-hub/` answers the page's own `/api/...` calls and the chat socket from inside the browser: the one files API (`/api/files/...`) kept in IndexedDB, settings, the model list from the person's provider, and a chat run that streams from that provider. It starts when no Zod server answers (always on `*.github.io`, with `?hub=browser`; never with `?hub=server`). Endpoints it cannot serve answer "not available in the browser version".

Keep secrets (the model key) out of the files API: they go to local storage only. Never log a key.

## Verifying a change

Build, serve (`bun run serve`) and open the page in a real browser. The page is one WebGL canvas, so check behaviour through the hub (`window.__zodBrowserHub`) or by eye in a real Chrome. Use a mock OpenAI-compatible server for chat tests; do not make live model calls.

## Style

Plain ES modules, no framework. Commit messages: a clear first line, then what changed, how it was checked and what was not verified.
