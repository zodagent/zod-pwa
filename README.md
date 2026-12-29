<div align="center">

# Zod

**The open source, local-first AI agent workspace and ChatGPT alternative that runs in your browser.**<br>
No server. No account. Works with OpenRouter, OpenAI, Ollama and LM Studio, and uses MCP tools.

[![MIT license](docs/badges/license.svg)](LICENSE)
[![CI](https://github.com/zodagent/zod-pwa/actions/workflows/ci.yml/badge.svg)](https://github.com/zodagent/zod-pwa/actions)
[![Daemon](docs/badges/daemon.svg)](https://github.com/zodagent/zod-daemon/releases)
&nbsp;[⭐ Star on GitHub](https://github.com/zodagent/zod-pwa/stargazers)

### [**▶ Try it now**](https://zodagent.github.io/zod-pwa/) &nbsp;·&nbsp; [Website](https://www.zodagent.com) &nbsp;·&nbsp; [Docs](https://www.zodagent.com/resources/docs) &nbsp;·&nbsp; [Download the daemon](https://www.zodagent.com/resources/download)

<a href="https://zodagent.github.io/zod-pwa/"><img src="docs/images/home.webp" alt="Zod: a chat with an agent on a blue camper van wallpaper" width="860"></a>

</div>

**Sponsors.** Zod is free, MIT-licensed and built in the open. If your company uses it, or wants an AI agent workspace that keeps its data in the browser, please [sponsor the work](mailto:contact@zodagent.com?subject=Sponsoring%20Zod): your logo goes here and on [zodagent.com](https://www.zodagent.com).

Zod is an open source, local-first alternative to a hosted AI chat app: an AI agent with memory, background agents and MCP connectors, built for privacy. It is a static website that is only the front end of the Zod daemon, a small program on your computer: open the link, set the daemon up on the first screen (install it, log in, set a password, add the browser extension), paste a model key, and talk to an agent that can look things up, remember what you tell it, run jobs on a schedule and use your own Chrome, your files and a terminal. **It asks before it changes anything** (except in Auto mode, which is yours to switch on). Your chats, notes, settings and model key are kept by the daemon, on your computer or on one of yours you reach with a password; the page keeps nothing.

<p align="center"><img src="docs/demo.gif" alt="A real run in Zod: the decision model scores each step, flags the delete as high risk and waits for Allow" width="860"><br><sub>A real run: Jev scores every step, checks the delete, calls it high risk (96%) and waits for your Allow.</sub></p>

## Why it is different

- **Drawn like a game, not a web page.** The whole interface is one [three.js](https://threejs.org) canvas: the sidebar, the chat, the settings, the wallpaper (even video wallpapers) and the transitions are all drawn by a small render loop, the way a game engine draws a scene. It is unusual, it looks nothing like a typical chat app, and it stays smooth.
- **A decision model drives the agent, so steps are fast and cheap.** Most agents let one big chat model both think and act, and pay big-model prices for every step. In Zod a small *decision model* ([Jev](https://openrouter.ai/docs/guides/community/jev) on the Decisions API) chooses every next step from a closed list, with probabilities, and the big *writing model* only writes the words. A decision is one short request: about **0.46 s at the median** in our own benchmark, and in an independent test [Jev cost 1/138 to 1/498 of a frontier chat model per decision](#benchmarks-why-a-decision-model) (with the catches listed there). So the expensive model runs for far fewer tokens. You also get a visible "Decided: …" line for every step. No decision model set? The chat model decides, as in any agent.
- **Safe by construction.** In Ask mode anything that changes something asks first, and a second check (safe, risk, on task) sends doubtful changes to you. In Auto ("runs on its own") nothing asks. Text from web pages, files and commands is treated as data, never as orders.
- **Nothing to host.** The page is static and has no server of its own (GitHub Pages); the daemon is the server, on your computer. The first screen is the setup, and you log in to your daemon with a password you set there. There is no Zod account.
- **Small on purpose.** The goal is the smallest thing that works, so the project removes code as often as it adds it. See [CONTRIBUTING](.github/CONTRIBUTING.md).

## Benchmarks: why a decision model

The decision steps of an agent are small, bounded choices, which is what a decision model like Jev is built for. These numbers are **not ours**: they come from an independent evaluation by [Vals AI](https://www.vals.ai/blogs/independent-evaluation-of-jev) (Jev 1.13, claim verification, 400 items) and from the open [jev-measured](https://github.com/WallerChen/jev-measured) reproduction.

| Cost per 1,000 decisions (Vals AI) | |
|---|---|
| Jev | **$0.02** |
| GPT-6 Luna | $0.10 |
| Claude Sonnet 5.5 | $4.95 |
| Claude Opus 5.5 | $9.64 |
| GPT-6 Astra | $18.00 |

- **Cost:** Vals AI measured Jev at about 1/138 the cost of Sonnet 5.5, 1/295 of Opus 5.5 and 1/498 of GPT-6 Astra on the same task. That is more than a 99% saving against frontier chat models. Jev's list price is $0.042 per million input tokens, with free output.
- **Speed:** a single decision takes about 0.1 s at the model (Vals AI), and latency barely moves from 1 to 64 questions in a request (0.10 s to 0.12 s). At 32 questions Vals AI measured Jev's median at 194× lower than GPT-6 Astra's. Over the internet, from a laptop, the repository above measured 350 to 560 ms; in Zod's own benchmark a decision took about 0.46 s at the median.
- **Accuracy:** on claim verification Jev scored 0.975, tied with GPT-6 Astra, GPT-6.1 Sol and GPT-6 Luna. On a legal-reasoning slice it came **last of twelve**. That is why Zod gives it only closed choices, fails closed on a missing or doubtful answer, and keeps a chat model for the writing and the hard thinking.
- **The catches:** against cheap chat models the saving is far smaller (the repository measured them at only 1.4× to 1.7× Jev's cost for small models, 18× for one nano model). TypeSafe's own claim of "193.6× faster, 444.6× cheaper" is a vendor figure; Vals AI found the cost part holds up. In Zod you still pay your chat model for the words, so your total saving depends on how much of a run is decisions. Run *Settings → Models → Test* to measure your own model.

## Data security

- **No Zod server, no account.** Chats, notes, settings and your model key are files in the daemon's folder (mode 0600), not in the browser: the first time a browser that already holds data meets the daemon, everything is sent to it, checked file by file by hash, and only then removed from the browser. The key goes only to the provider you linked. There are no analytics in the app.
- **What does leave your browser:** your messages and tool results to your model provider; a short, trimmed slice of the conversation to your decision model's provider if you set one; the wallpaper list and version file from GitHub; wallpaper previews through wsrv.nl; and, if you install the daemon, the agent's web searches and page reads.
- **The agent is kept in check.** In Ask mode changes ask first, a second check (safe, risk, on task) sends doubtful ones to you, and fixed rules always ask for secrets, destructive commands and long query strings; Auto mode runs without asking, so use it where you accept that; text from outside is treated as data and screened for hidden instructions; background agents can only look.
- **The daemon** listens on 127.0.0.1 unless you say otherwise, pairs a browser with a one-time code or your password (kept as a PBKDF2 hash), gives each paired browser its own revocable token, holds off repeated wrong guesses, keeps its admin token in a private file, allows only the app's own address, has switches for file and shell access, and updates only to signed releases.
- **Limits:** anyone with your browser profile can read what the browser stores, your provider sees what you send it, and a decision model can be wrong, which is why approvals and rules come first.

The full version, with how to report a vulnerability, is on [zodagent.com/legal/security](https://www.zodagent.com/legal/security) and in [SECURITY](.github/SECURITY.md).

## What you can do

<table>
<tr>
<td width="50%"><img src="docs/images/chat-allow.webp" alt="The agent asks before it acts"><br><b>Asks before it acts.</b> Every step shows as a line you can read; changes wait for your Allow.</td>
<td width="50%"><img src="docs/images/routines.webp" alt="Routines that run on a schedule"><br><b>Routines.</b> Say it in a sentence; it runs on a timetable, even with the page closed (daemon).</td>
</tr>
<tr>
<td><img src="docs/images/connectors.webp" alt="Connectors"><br><b>Connectors.</b> Add any MCP server through the daemon and the agent can use it.</td>
<td><img src="docs/images/search.webp" alt="Search everything"><br><b>One search bar</b> across your chats, notes and settings.</td>
</tr>
<tr>
<td colspan="2"><img src="docs/images/settings-theme.webp" alt="Themes and wallpapers"><br><b>Yours to shape.</b> Themes, wallpapers, languages (right-to-left too), and a backup you keep in a folder you choose.</td>
</tr>
</table>

Also: Zod runs itself. Ask it in a sentence to change any setting, make, rename, move or delete chats, write its own skills and agents, or save, switch off and remove routines (changes that loosen what it may do always ask you). Background agents that look things up while you carry on, notes the agent keeps between chats, web search and page reading (with the daemon), and a status tool that tells the agent (and you) what is connected and running.

## How it fits together

```mermaid
flowchart LR
  you((You)) --> app["Zod app<br/>(this repo, in your browser)"]
  app -- your key --> model["Your model provider"]
  app <-- "pair once" --> daemon["Daemon (Go, MIT)<br/>files, terminal, routines, MCP"]
  daemon <--> ext["Chrome extension (MIT)<br/>your own Chrome"]
```

| Part | What it is | Repository |
|---|---|---|
| **The app** | the web app, a static site on GitHub Pages | this repository (MIT); it replaces the older desktop app in `zodagent/zodagent`, which is archived |
| **The daemon** | one small Go program: browser tools, files, a terminal, scheduled routines, an MCP server, Docker | [zod-daemon](https://github.com/zodagent/zod-daemon) (MIT) |
| **The Chrome extension** | the agent's hands in your own Chrome | [zod-browser-extension](https://github.com/zodagent/zod-browser-extension) (MIT) |

The app works alone. Whatever needs a computer (files, a shell, Chrome, routines, connectors, backup to a folder) belongs to the daemon, and the app says so where it is missing.

## Quick start

1. **Open** https://zodagent.github.io/zod-pwa/ (use the install icon in Chrome or Edge to keep it as an app).
2. **Link a model** in *Settings → Models*: a free [OpenRouter](https://openrouter.ai/keys) key works, or any OpenAI-compatible address such as Ollama or LM Studio. Optionally pick a *decision model* there too.
3. **Optional, for the full thing:** install the daemon and the extension, then pair once.

   ```bash
   curl -fsSL https://github.com/zodagent/zod-daemon/releases/latest/download/install.sh | sh
   zod-daemon open      # opens the app already paired
   ```

   Windows: `irm https://github.com/zodagent/zod-daemon/releases/latest/download/install.ps1 | iex`

A browser asks the provider directly, so the provider has to allow requests from web pages. OpenRouter does; for a local model such as Ollama set `OLLAMA_ORIGINS` to this site's address.

## Run it yourself

```bash
bun install
bun run dev        # builds the site and serves it on http://127.0.0.1:8790
bun run check      # lint, size/safety/type ratchets, knip, then the unit tests
```

`bun run build` writes the static site to `dist/`, which is what GitHub Pages serves.

## FAQ

**Is Zod an open source ChatGPT alternative?** Yes: MIT licensed, bring your own model (OpenRouter, OpenAI, Ollama, LM Studio or any OpenAI-compatible address). The chat goes from your browser straight to it. There is no Zod server and no account.

**Does it work with Ollama and local models?** Yes. Link the address in *Settings → Models*. For a local model, allow this site in the server's origin setting (for Ollama, `OLLAMA_ORIGINS`).

**Does it support MCP?** Through the [daemon](https://github.com/zodagent/zod-daemon): it starts MCP servers as connectors and hands their tools to the agent, and it is itself an MCP server for Claude Code, Cursor and other MCP clients.

**Can the agent use my browser and files?** With the daemon and the [Chrome extension](https://github.com/zodagent/zod-browser-extension): your own logged-in Chrome, your files and a terminal. Anything that changes something asks first.

**Where are my chats and API key?** In the daemon's folder on your computer (`~/.config/zod-daemon/hub/` on Linux): chats, notes and settings as files, the key in a private file. The browser keeps nothing but its own access to the daemon and a few display settings (the sidebar width and the like). To use a daemon on another computer, give its address (https) and password on the first screen.

**What is the decision model?** An optional small model on the Decisions API (for example Jev) that picks each next step from a closed list while the chat model writes the words. Without one, the chat model decides.

## Contribute

Zod is open source under the [MIT license](LICENSE), and the best pull request **removes** something. Look for [good first issues](https://github.com/zodagent/zod-pwa/labels/good%20first%20issue), read [CONTRIBUTING](.github/CONTRIBUTING.md) and the [Code of Conduct](.github/CODE_OF_CONDUCT.md), and ask anything in [Discussions](https://github.com/zodagent/zod-pwa/discussions). Report security problems as in [SECURITY](.github/SECURITY.md). Third-party material is listed in [THIRD_PARTY](THIRD_PARTY.md).

## Sponsors

Zod is built by a small team and stays small on purpose. Sponsors pay for the time to keep it that way: signed daemon releases, the benchmarks, security fixes and the removal of code nobody needs.

**Your company could be here.** Companies that sponsor get their logo and a link in this README and on the website's home page. To sponsor, or to ask what is possible, write to [contact@zodagent.com](mailto:contact@zodagent.com?subject=Sponsoring%20Zod). Individuals can help just as much with a ⭐, a bug report or a pull request.

If Zod is useful to you, a ⭐ helps other people find it.

[![Star History Chart](https://api.star-history.com/svg?repos=zodagent/zod-pwa&type=Date)](https://star-history.com/#zodagent/zod-pwa&Date)

## Layout

- `src/client/runtime/browser-hub/`: answers the page's own requests in the browser: files (IndexedDB), the chat run, the decision harness, settings, backup.
- `src/client/three/`: the screens (one canvas). `src/shared/`: code both share. `buildScripts/`: the build, a static server and the ratchets.
