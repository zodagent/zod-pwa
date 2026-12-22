# Zod

Zod is a local-first agent workspace that runs **in your browser**: chat, search and settings in one app, installed from the page as a web app. There is no server and no account. Your chats and settings are files kept in your browser, and the chat goes straight from your browser to the model provider you link.

**Open it:** https://zodagent.github.io/zod-pwa/ &nbsp;·&nbsp; [zodagent.com](https://www.zodagent.com)

## What runs where

| Part | What it is | Repository |
|---|---|---|
| **The app** (this repository) | the web app, a static site on GitHub Pages | open source (MIT) |
| **The daemon** | a small Go program: browser tools, files and a terminal, scheduled routines, an MCP server, Docker | [zod-daemon](https://github.com/zodagent/zod-daemon) (MIT) |
| **The Chrome extension** | the agent's hands in your own Chrome | [zod-browser-extension](https://github.com/zodagent/zod-browser-extension) (MIT) |

The app on its own can chat with any OpenAI-compatible model (OpenRouter, OpenAI, Ollama, LM Studio and others) using a key you paste in Settings. The key stays in this browser. Whatever needs a computer (files, a shell, controlling Chrome, routines, connectors) belongs to the daemon, and the app says so where it is not available.

A browser asks the provider directly, so the provider has to allow requests from web pages: OpenRouter does; for a local model such as Ollama set `OLLAMA_ORIGINS` to this site's address.

## Run it yourself

```bash
bun install
bun run dev        # builds the site and serves it on http://127.0.0.1:8790
```

`bun run build` writes the static site to `dist/`, which is what GitHub Pages serves.

## Checks

```bash
bun run check      # lint, the size, safety and type ratchets, knip
bun run test
```

## Layout

- `src/client/` the app: one three.js canvas, its screens, and `runtime/browser-hub/` (the files API in IndexedDB, the chat run, the chat socket) that answers the page's own requests
- `src/shared/` code the app shares (chat markdown, schedules, shortcuts, the logger)
- `buildScripts/` the build, a static server and the ratchets

## Contributing and license

Zod is open source under the [MIT license](LICENSE). The aim is the smallest thing that works: pull requests that remove code, steps or screens are as welcome as fixes. Read [CONTRIBUTING](.github/CONTRIBUTING.md) and the [Code of Conduct](.github/CODE_OF_CONDUCT.md); report security problems as in [SECURITY](.github/SECURITY.md). Third-party material is listed in [THIRD_PARTY](THIRD_PARTY.md).
