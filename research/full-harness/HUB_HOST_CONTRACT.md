# What the hub needs from its host (so it can run in the daemon)

A request from the daemon side: the hub (the harness loop, System 1 and System 3 decisions, jobs, chat sessions, state) should be able to run headless in the daemon so every MCP client benefits, while the PWA becomes the user interface. **This note moves no code.** It lists what the hub asks of whoever hosts it, which of those the PWA must keep, what would have to change, and what the owner has to decide first. Evidence labels: **M** read from the code or measured here, **R** my reading, **U** untested.

## 1. The finding that matters: the hub already has a host contract, and it already runs headless

- **M** `createBrowserHub(options)` (`src/client/runtime/browser-hub/index.js`) is written against injected parts, not browser globals: `files`, `secrets`, `fetchImpl`, `version`, `build`, `origin`, `applyUpdate`, `versionUrl`, `libraryUrl`, `retryMs`, `raise`. Requests go in through `hub.handle(method, path, search, body)`; events come out through `hub.sockets.add({ deliver(text) })`; `hub.refresh()` loads settings.
- **M** It already runs in two hosts: the page (via a Web Worker, `worker.js`, which speaks a small message protocol with the page: `init`, `ready`, `req`/`res`, `pair`, `visible`, and back `event`, `secret`, `notify`, `applyUpdate`), and **Bun**, in this repository's 490 tests and in the two game labs (`src/client/runtime/micro/real/harness-game.js`, `harness-session.js`), which have played millions of tasks through the real loop with an in-memory store and a scripted `fetchImpl`. No browser, no daemon, no network.
- **M** `src/client/runtime/browser-hub` is about 7,700 lines in 57 files. Outside it the hub imports only pure modules (`src/shared/*`, `micro/*`: the networks and packs). Browser APIs appear in a handful of files, listed in section 4.
- **R** So the work is "write a second host" (a disk store, a secret store, a notification path, an approval path, a model path for callers that bring their own model), not "port the loop". The two real seams that are missing are in section 3.

## 2. What the hub asks of a host

| Need | What the hub does | Interface today | In the daemon |
|---|---|---|---|
| **Storage** | Text files at relative paths: `read(path)`, `write(path, text)`, `remove(path)` (a file or a folder), `list(dir)` -> `[{ name, dir, size, mtime }]`. Nothing else. | `createFileStore(adapter)` over `memoryAdapter()` or `idbAdapter()` (`store.js`) | A directory on disk (for example `~/.zod/hub/`). Write each file atomically (write a temp file, rename). The hub queues appends to one chat's journal itself; it does not lock across processes, so **one hub per directory**. |
| **Paths used** | `workspace/settings.json`, `workspace/projects.json`, `workspace/routines/`, `workspace/notifications/`, `chats/<id>.md`, `journal/<id>.md`, `memory/*.md`, `skills/*.md`, `agents/*.md`, `plans/*.json`, `habits/shadow.json`, `traces/rows.json`, `uploads/*`, `cache/models/blind-controller.pack.json`, `cache/wallpaper-library.json`, `state/routines/<id>.json` | the same `files` object | a folder layout; a chat is already a markdown file, so the PWA can read a synced or backed-up folder as well |
| **Secrets** | `get(key)` / `set(key, value)` for `llmApiKey`, `decisionApiKey` and (in the page) the daemon's pairing token. Never written to the files API, never logged, never sent to a tool. | an object with `get`/`set`; the page keeps them in `localStorage` | a file mode 0600 or the OS keychain. **No MCP caller may read them**: no tool returns a secret, and `zod_settings` must keep refusing to. |
| **Network** | `fetchImpl(url, init)` for: the model provider (`/chat/completions` as server-sent events, `/decisions`, `/models`), the site's `version.json` and wallpaper list, the model pack download. Uses `AbortSignal.timeout`, `ReadableStream`, `Response`. | injected | Bun's `fetch`. Nothing browser-specific. |
| **Clock and timers** | `Date.now`, `performance.now`, `setTimeout`. `clock.js` sleeps in a Web Worker so a hidden tab does not throttle a run, and falls back to `setTimeout`. Budgets (`runSeconds`, `runModelCalls`, `runSteps`), the requester's rate-limit waits and System 3's waits all use them. | globals | plain timers; **runs then survive the page closing**, which the page cannot do today |
| **The gate and approvals** | `permissionFor` (settings), `ruleFlag` (secrets, destructive commands, long queries, always asks), the decision model's doubt in Auto mode, then `approve(runId, mid, text)`: emits a `confirm` event, posts an approval notification and **waits** for `POST /api/confirm`. The pending asks live in memory. | `chat.js`, `gate.js` | needs **at least one approver channel**. See section 3 (b). |
| **Events out** | `state_patch`, `ui_command`, run events (`msg_start`, `token`, `tool_start`, `tool_end`, `confirm`, `done`...), delivered as JSON text to every socket added. | `hub.sockets` | a WebSocket or event stream to every connected UI |
| **A model for words** | System 2: the reply (`speak`), a consulted step and the arguments of a call (`askChat`, `writeArgs`), a plan (`planOf`), the summary of a long chat (`compress.js`), `llm_write`, chat titles, theme and component making (`make.js`), label translation (`i18n.js`). All through `requestTurn` / `fetchImpl` to an OpenAI-compatible provider. | `providerOf(settings, key)` | Zod's configured model for a Zod user. **For a third-party agent, the caller's model**: see section 3 (a). |
| **A model for decisions** | System 1 (`/decisions`, `decide.js`) and System 3 (the policy host, `policy-host.js`, plus the packs). Pure JavaScript and numbers; no host needs. | injected `fetchImpl` for System 1 | unchanged |
| **Tools** | `useTool` runs Zod's own tools (`zod-tools.js`), routine tools, and the daemon's tools through `agent.link.call(name, args)` (HTTP with a bearer token to `/mcp`). | `daemon.js` | the link becomes a direct in-process call, no pairing, no token. **Tools owned by a caller** (an MCP client's own) are not reachable by the hub: see 3 (c). |

## 3. The three seams that do not exist yet

**(a) A "writer" seam, so the caller's model writes the words.** Today every System 2 use goes through one function, `requestTurn(st, provider, messages, tools, toolChoice, label)`, and reads an OpenAI-style stream. Two ways to let a third-party agent's model write instead:
1. *Shim at `fetchImpl`*: intercept `${base}/chat/completions`, ask the caller through MCP sampling (`sampling/createMessage`), and hand back a synthesised stream. Smallest change (no hub edit) but needs a client that supports sampling, and a client that supports tools in sampling for consulted steps and arguments. **U**
2. *A step API*: the loop becomes a coroutine that **yields** whenever it needs words: "write this reply", "fill these arguments", "choose among these tools", and the caller answers on the next call (`zod_next`). The five places it would yield are `speak`, `askChat` (consult and `writeArgs`), `planOf` and `compress.js`'s summary. Works with any client; costs one extra round trip per yield; and it is the better fit for the stated goal (fewer model tool calls) because the decision model, not the caller's model, picks every step that does not need words. **R**

Features that need System 2 and so must be disabled or yield in caller mode: the reply, planning, long-chat summary, titles, theme and component making, label translation.

**(b) An approver channel when no window is open.** The pending-approval map is in memory, so a restart loses it. With no UI connected a third-party agent's gated call needs one of: deny (the safe default), MCP elicitation if the client supports it, or an operating-system notification plus a pending list the PWA reads later. **The enforcement must not depend on the caller**: settings that loosen a protection (`permAsk`, `yolo`, `self.js` `loosens`) must be unreachable from a caller's session, and Auto mode (`yolo`) must be the owner's setting only.

**(c) A caller identity and caller-owned tools.** The hub assumes one person at one window. With MCP callers it needs a session id and a caller kind (the Zod UI, or a third party) on every call, so that: the settings, library, chat-management, wallpaper and theme tools exist only for the Zod UI; and a tool the caller owns (not in the daemon) can be chosen by System 1 and then **handed back to the caller** (a pending call that the caller's next `zod_next` resolves with its result), the same way approvals already wait for an answer. System 1 already works from a list of offered tools passed in, and from a history the caller supplies, so this is plumbing and not a new decision model. **R**

## 4. Which files are browser-bound (and what the PWA must keep)

| File | Why | Fate |
|---|---|---|
| `install.js` (31 uses) | service worker, update check, "Update now" | **PWA only**. A daemon-hosted hub has no use for it (`applyUpdate` is a no-op). |
| `worker.js`, `remote.js` | the Web Worker host and the page's side of its protocol | **PWA only** (they are the browser host). The daemon gets its own host module. |
| `store.js` | `idbAdapter` (IndexedDB) | the adapter is browser-only; `createFileStore` and `memoryAdapter` are portable. The daemon writes a disk adapter. |
| `notifications.js` | the desktop `Notification` API, behind `typeof` checks | portable; headless it just does not show a desktop notification (`raise` can do an OS notification instead). |
| `clock.js` | a Worker-based sleep | portable (falls back to `setTimeout`). |
| everything else | no browser API | portable as it is |

What the **PWA must keep** whichever way the hub moves: drawing the interface; reporting `windowState` (the page open, the chat shown) and executing `ui_command` (open a page, move a chat into a folder); the desktop notification; wallpapers, themes and the translation of labels (they need a window and, today, a model); the service worker and updates; reading a synced session or a backup folder; and, if the owner wants the app to work with no daemon, **the browser hub as a fallback**, which means two hosts for one source tree (the daemon would ship the same `browser-hub` files, built from this repository, so the two cannot drift).

## 5. What would have to change in the hub, smallest first

1. A `host` module per environment (`host-browser.js`, `host-daemon.js`) that builds the options for `createBrowserHub` (disk store, secret store, `raise`, approval policy). No change to the loop.
2. A caller kind and session id in the run's state; the Zod-only tools check it. (Extends `ctx`; `toolsFor` in `chat.js` filters.)
3. The writer seam, step API first: five yield points and a `zod_next` tool. This is the one real change to `harness.js`, which is at the 600-line limit, so it needs the same extraction I did for the levers (`harness-helpers.js`).
4. A pending-call resolver for caller-owned tools, shaped like `approve`.
5. A session log that shows what System 1 and System 3 did (the decision rows already exist and are saved in the chat file) plus a one-paragraph summary of what a third-party agent did through MCP (a new row kind).

## 6. What the owner has to decide first

- **The "no server" rule.** `CLAUDE.md` says the PWA has no server and the daemon is a separate repository. Putting the hub in the daemon reverses that for the PWA's normal mode. Nothing here moves until it is signed off.
- **One copy of the hub or two.** Shipping the same source into the daemon (built from this repository) keeps the fallback and the daemon in step but means the daemon's release carries the hub and needs the same update path as the daemon (signed releases already exist for it). A separate copy would drift.
- **Where state lives.** If the hub runs in the daemon, the daemon's folder is the truth and the PWA syncs; the PWA's IndexedDB copy becomes a cache. Chats are markdown files, so a folder backup and a live sync are the same format.
- **The approval policy for callers with no window** (deny, elicit, or notify-and-queue).
- **What a third party may see**: not the owner's chats unless asked, never secrets, never the settings.

## 7. Keep the claims honest

The game results in `research/real-game/NOTES.md` and `research/real-session/NOTES.md` (stand-in models, no real model) say that step-level System 3 control buys **accuracy and a modest request cut, not large savings** (+0.36 chat requests per game when it checked answers; about 10% fewer chat requests and 2.6% lower cost per task with the replay and render levers). Steering never fired on the installed PWA's real runs. The savings a daemon-hosted hub can promise a third-party agent come from **delegation** (the decision model picks the steps, so the caller's model is not asked which tool next), **replay** (a repeated request needs no decision and no argument-writing request) and **cache**. None of these has a real number yet: measure cost per task at equal correctness on real use before quoting one, and do not quote the games' numbers as a prediction.

## 8. What the daemon now implements of this (30 Dec 2026)

The owner's direction is that the PWA stores nothing and the daemon is the source of truth. The daemon side of section 2 ("Storage", "Secrets", "Events out") exists, and the PWA already uses it. The loop itself is still the browser hub (section 5, items 1 to 5, are not done).

**Storage** (`zod-daemon/hubstore.go`, every route needs a token): `GET /api/daemon/hub/index` (`{ id, rev, files: [{ path, size, mtime, sha }] }`, SHA-256 of each file), `GET /api/daemon/hub/file?path=`, `POST /api/daemon/hub/put` (`{ path, text, keep? }`, atomic; `keep` copies the file it replaces to `hub/trash`), `POST /api/daemon/hub/remove` (a file or a folder). Files live in `<data dir>/hub/files/<path>`. Paths cannot leave that folder. Every change is a `store` event on `GET /api/daemon/events` (`{ rev, op, path, mtime, sha }`); a file changed outside the daemon (an editor) is noticed within 5 s and told the same way.

**Secrets**: `GET /api/daemon/hub/secrets` (names only), `GET|POST /api/daemon/hub/secret`. The model keys (`llmApiKey`, `decisionApiKey`) live here, in a 0600 file. The browser keeps only the pairing token.

**How the PWA uses it** (`browser-hub/daemon-backed.js`): the working copy is in memory, filled from the daemon at every start. The first time a browser that already holds data meets the daemon: (1) every file it holds is sent up (identical content left alone; a newer browser copy replaces the daemon's, which goes to the daemon's trash; an older one is kept beside the daemon's under `imported/`), (2) the daemon's index is read again and each file sent must be there with the same hash, (3) only then the browser's own store is emptied, (4) the daemon's files are read in. Any file that does not verify stops the move and nothing is deleted. After that a write is sent to the daemon a moment later (and retried), and the stream's `store` events keep the page current. A daemon without these routes (404) leaves the browser's store as it was.

**Sessions of MCP clients** (`sessions.go`): every MCP client's calls are recorded (the tool, a clipped copy of the arguments and answer, secret-looking values hidden) as one file per session, `GET /api/daemon/sessions[/<id>]`, `POST /api/daemon/sessions/remove|clear`. The PWA shows each as a read-only chat. Switch: `zod-daemon access sessions on|off`.

**Cost saving every client feels** (`savings.go`; not the decision models): answers are compact JSON; a file an MCP client read and has not changed is not sent again (`fresh: true` sends it); the same `web_fetch` / `web_search` within 90 s is replayed. Counted in bytes, per session and in all (`GET /api/daemon/savings`, `_meta.zod` on each answer). First measurement (a scripted client, 4 calls, one repeated read of a 5 KB file): 11,483 bytes answered, 6,122 given, 46.7% spared. That is a measurement of this mix of calls, not a prediction for real use; measure on real sessions before quoting a number. The delegation saving (the decision models choosing steps for a caller) is not in the daemon yet.

**Who may use it** (`auth.go`): the admin token (the CLI and MCP clients on this computer), plus one token per paired browser (named, listed with `zod-daemon pairings`, revocable one by one; pairing no longer hands out the admin token). A browser pairs with a one-time code or with the daemon's password (`zod-daemon password set`, PBKDF2-HMAC-SHA256, 600,000 rounds). Wrong pairings are counted per address and held off (5 free, then 30 s doubling to 15 min). A daemon on another computer must be reached over https (a reverse proxy or tunnel in front of it, `host` set in `config.json`): the daemon itself does not do TLS, and the PWA refuses a plain-http remote address.
