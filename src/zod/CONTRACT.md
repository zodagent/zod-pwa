# The ZOD object: the smallest contract

The object is one file, `src/zod/zod.js` (`createZod`), and one prompt file, `src/zod/ZOD.md` (`PROMPT`, the one copy the app's harness and the MCP server import, and what an environment's own `ZOD.md` mirrors for other hosts). There is no agent loop here: the host's engine (the decision engine, `src/engine`, in the app) is the only loop. `index.js` only re-exports it.

One object is the whole logical system. An agent that can read JavaScript needs nothing else to operate it.
This page says what is inside the object, what the host must supply, and what is deliberately not here.

## Inside the object (`createZod(host)`, `src/zod/index.js`, no dependencies, no `eval`)

| Part | What it is |
|---|---|
| `instructions` | What the AI is told: how to look, act and extend. |
| `state` | Plain data that survives restarts. |
| `capabilities` | Functions from the host: `zod.capabilities.<family>.<action>(args)`. Each carries `.contract` (id, summary, risk, input schema) and `.script` (the contract plus the code that really runs). |
| `code`, `agents` | What the AI added: functions it can inspect (`.script` is their source). Routines appear as `code.routines.<name>`, the ones that ship with Zod and the owner's files of `host.routines()` alike (below). |
| `help()`, `inspect(path)`, `source(path)` | Self-description. `source` is the implementation, never a wrapper. |
| `extend(path, source)` | Add to `code.*`, `state.*`, `agents.*` only, with the person's approval. The core is frozen and cannot be replaced. |
| `execute(action)` | Run one action's source against the object, with a timeout; an error is an observation, not a crash. |
| `save()`, `load()` | State and extension source. Live resources are reconnected by the host. |

An action is `{ type: 'run', source }` or `{ type: 'extend', path, source }`.

## Routines (`core/routine-folders.js`, `schedules/routines.js`, `schedules/routine-hooks.js`, `schedules/routine-run.js`, capability families `routines` and `app`)

A routine is one file `workspace/routines/<id>.js` (or a program in another language) or a folder `workspace/routines/<name>/`: `CONTEXT.md` (header `name`, `when` (when it fits), `runs` (when it runs by itself: `weekdays 09:00`, `by hand`), `off`, `hooks`, `commands`, `tools`, then plain words), and optionally `run.js` (the routine itself: a script body with `zod` and `input`), `hooks.js`, `tests.json`. There is no separate "mode": a routine that is a folder can run by itself, add its words to the system prompt, turn tools off (it can only narrow), react to events, answer slash commands and give the model tools. A routine is on until `routines/<id>.off` exists beside it, and any number are on at once. Extensions are routine folders with a `run.js`: `code.<id>` is the `run.js` of routine `<id>`.
- `hooks.js` is one function, `async (event, e, state) => answer`, run in the script sandbox READ-ONLY (a call that changes something is refused) at `prompt.submit`, `command.run`, `tool.call`, `tool.run`, `turn.complete`, `routine.done`, `ui.panel`. It may answer `deny`, `rewrite`, `context`, `text`, `value`, `toast`, `status`, `panel`, `state`, `sound`, `theme`; it can say no, never yes. An event goes through every routine that handles it, in name order. Time limit 5 s, three failures in a row unload it.
- Code runs only for the exact files the person approved (`approveFolder`, a hash over the files, kept in the private decisions folder), only while the routine is on, never in safe mode. Only the person approves or switches safe mode (`/flow/zod/routines`); the model's `zod.routines.*` cannot.
- A routine's `run.js` is planned first like every routine; unattended it runs only what is set to allow. Everything the agent can reach is on `zod`: files, the terminal, the browser (the Chrome extension), connectors, and `zod.app.*` (settings, so the theme, the wallpaper and the model; folders and each folder's `.zod/settings.json`; chats; the bell). The settings that give the agent new powers stay the person's.
- Every change is snapshotted (`state/routines/snapshots/`) and logged (`state/routines/log/`); `undo` restores the last snapshot.

## Routine files (`src/zod/routines/`, `host.routines`)

A routine file is one JavaScript function in one file (first line `// <when> — <what>`; `by hand` as the time for one that runs only when asked). `createZod({ routines: () => [{ name, source, doc }] })` loads them as `code.routines.<name>`, readable with `zod.source`; `routinesFrom(...dirs)` (core/routine-files.js) reads folders, a later folder's file replacing an earlier one's, so the owner's `scripts/` wins over the shipped ones. They are the owner's files, so loading them is not an `extend`; everything they do goes through `zod.capabilities` (with the host's approvals). Shipped: `version` (write / undo / redo / restore with `.history/`; nothing is overwritten without being kept) and `memory` (notes in `memory/`: when the files root is the app's workspace folder, `<vault>/workspace/`, these are the very files the app's Memories tab shows and the backup takes). Knowledge is ordinary `.md` files; an index would only be an optimisation. In the app, memories are already these files (`workspace/memory/<id>.md`, `core/workspace.js`, in the backup), and so are chats (below); the scripts are not yet wired to the app's sandbox, and history is still the app's own code.

## Links between documents (`shared/links.js`)

The repo's own documents and the README in each data folder link to each other with `[[Name]]`, `[[Name|alias]]` and `[[Name#Heading]]`; tests keep them pointing at real files. Zod has no notes feature of its own: what it keeps is chats, memory, agents, routines and settings.

## No accounts

Zod has no accounts: no sign-in, no profile and no service of Zod's own that a person's files depend on. The environment, its programs and its local capabilities work from the first start, on this computer. Who is using it is a display name in `settings.json`.

## Other hosts

Claude Code, OpenCode, Codex and any other agent enter an environment folder, read its `AGENTS.md`, which points at `ZOD.md`, and use their own tools on the files. Programs are plain files run with their own runtime (the contract is in `ZOD.md`). The app's MCP server is one optional way to reach the same capabilities; it imports the same `PROMPT`.

## The host supplies (`createZod({ ... })`)

| Host member | Why it is the host's |
|---|---|
| `execute(source, zod, { signal })`, `compile(source, zod, path)` | Running code safely is not something an object can do for itself. Apps use `sandbox.js` (the script sandbox, planned effects, the capability registry). A trusted standalone owner uses `localExec()` (host.js), which is **not** a security boundary. |
| `capabilities` | Files, network, browser, apps: what this environment really offers (`registry.js` bridges the app's registry). |
| `store` | Durable key/value for a program's own state (`fileStore`): `a:b` is the file `a/b.json`. |
| `approve(action)` | Asking the person. The AI cannot grant itself permission. |
| `timeoutMs` | The per-action limit. |

## What is on the object in the app

Everything below is an existing capability or function, exposed through the registry; nothing is kept twice, and every call goes through the same kernel
(validation, the person's off/ask/allow, approval, an effect record). A fresh process completes the registry on demand (`ensureCapabilities`), without
replacing what a chat already built.

| Path | What it is | Real implementation underneath |
|---|---|---|
| `capabilities.<family>.<action>` | every tool of the app, every connected MCP server's tools (`mcp.<server>.<tool>`) | the capability registry |
| `code.routines.<name>` | the routines: each is one function, its file is the source (below) | `workspace/routines/<id>.js` and the script runner |
| `capabilities.app.*` | settings, folders (and the one to work in), chats (start one, write in one), the bell, connectors, wallpapers, the backup, updates, diagnostics | `schedules/app-capabilities.js`, `schedules/app-do-capabilities.js` |
| `capabilities.routines.*` | routine folders: folders, read, save, switch, remove, undo, describe, validate, test | `schedules/routine-folder-capabilities.js` |
| `capabilities.agent.*`, `capabilities.model.*` | a sub-agent in a chat of its own, a question to the model (registered when a chat starts) | `agent/subagent.js` |

### Chats are files

A chat is `workspace/chats/<id>.md` (`server/chat/chat-files.js`), in the backup with the rest of the workspace folder: a small header (title, id, created, kind, parent chat id for a sub-chat), then the turns in order as `## user` / `## assistant` sections, a turn's small details (id, time, sender) in a comment line under its heading, and each tool call as one short indented line (name, status, id, a summary of its arguments and result). Plain text any editor can read, and one a person may edit. The run engine appends turns as a chat goes (`chat/chat-persist.js`); the canvas reads the chats from the files through `/api/files` and searches them itself (`shared/chat-markdown.js`). Nothing else keeps a copy: no key of the app document and no search index. The engine's own record is the journal, `state/journal/<chat>.jsonl` (below), separate from the chat file. Chats saved by earlier builds (the document's `runs`) are not carried over.

### The four tools and routines

The model has four tools: `files_list` and `files_read` (to look, inside the data folder: `workspace/` and `state/` readable, never the private config folder), `routine_run` (JavaScript against `zod.*`, sandboxed: the way every job is done) and `routine_save` (keeps a program that worked as a routine, after the person says yes). Writing a file, running a command, the browser, the web and every connector are capabilities a script reaches (`zod.files.write`, `zod.terminal.run`, `zod.browser.*`, `zod.web.*`, `zod.mcp.<server>.<tool>`), with the same approvals. A job is planned as one script, run, checked against what was asked and fixed until it is done; then the person is asked whether to keep it as a routine.

`routines/` is the one virtual folder: routines that ship with Zod (`src/zod/routines`) and the owner's own (`workspace/routines`), one function per file, the first comment line says what it does, the owner's file replacing a shipped one of the same name (`server/core/routine-files.js`). The prompt says: list routines, read what you need, run it with `routine_run`.

Approvals, person-only rules and the sandbox are code and unchanged: `files_write` asks, `terminal_run` asks for anything that changes. Every folder of the data tree has a README (`server/core/data-readmes.js`); the repo's are [[src/server/README]], [[src/client/README]] and [[src/zod/README]].

### The server contract: a thin host

The canvas does not ask the server for chats, routines, settings or notifications: it reads and writes the files. The server's job is what a page cannot do.

| Surface | What it is |
|---|---|
| `GET` / `PUT` / `DELETE /api/files/<path>` (`hub/files-api.js`) | The one files API. `GET <dir>/` lists a folder, `GET <file>` reads it, `PUT` writes it whole and atomically (a temp file renamed over the old one), `DELETE` removes a file or a folder. This computer only. `workspace/` and `state/` can be read; only `workspace/` can be written (`state/` holds the permission table and the record of what was done). the private config folder (keys, tokens, approvals) and `locks/` are never reachable. A path with `..`, an absolute path, a backslash, or a link that leaves the tree is refused. |
| the event stream (`/zod-chat`) | Run events, and the patches that tell an open window a file changed. |
| `POST /api/chat`, `/api/stop`, `/api/confirm` | Start, stop and answer a run. The decision engine drives it; the tool gate and the person's Allow / Deny stay on the server. |
| settings write (`POST /api/state`) | Settings are written by the server because the secrets among them go to the private config folder, never into `settings.json`. The window never reads a secret back. |
| routines (`POST /api/schedules/op`) | Save, toggle, run, remove: running needs the approval of the exact file, which lives in the private config folder (`~/.config/zod`), and the clock runs in the server. |
| terminals, workspace folder, MCP, updater, backup, vaults, wallpaper | What needs the operating system: a shell, the work folder, a program started for an MCP server, an installer, a backup file. |

Each kind of file has one shared reader: `src/shared/chat-markdown.js` (a chat), `src/shared/frontmatter.js` (settings and notifications), `src/shared/routine.js` (a routine and its runs) and `src/shared/schedule.js` (when). The server writes with them and the canvas reads with them (`client/three/zodFiles.js`), so a format has one definition.

### Settings, notifications and to-do lists are files

`workspace/settings.json` is the app's settings, one JSON object (`core/settings.js`). A setting that is a secret by name or by shape (`core/secrets.js`: provider keys, tokens, passwords) is never in it: each is one file in the private config folder (`~/.config/zod`) (`private/llmApiKey.txt`), which the backup never takes and a restore never touches. A notification is `workspace/notifications/<id>.md` (a few header lines, then its text), a chat's to-do list is `workspace/todos/<chat id>.md` (a markdown checklist: `- [ ]`, `- [~]` doing, `- [x]`). `GET /api/state` builds `settings`, `notifications` and `runs` from these files. The app's own bookkeeping is small files in `state/<kind>/` (tool settings, usage per day, effects, run events, extensions, teams); what says what may run (routine approvals, run authority) is in the private config folder (`~/.config/zod`).

Not exposed on purpose: the private config folder (it holds keys and tokens).

## What only the person may decide (`shared/person-only.js`)

The settings that give the agent new powers (terminal, browser, computer), widen what runs without asking (Auto mode, the permission
tiers) or send its work elsewhere (the model and search addresses), and the folder it works in (`workFolder`; the agent moves between the folders the person added with `zod.app.folder_use`); and connecting an MCP server (which may start a program on this computer).
The agent can read them and ask, but the person answers, every time. Auto mode, a program's approved plan, an approved routine file and a run with nobody
watching never stand in, and naming the capability through `capability_do` is the same call. Enforced in the harness and the script runner,
not in the model's instructions.

## A routine is one file

`workspace/routines/<id>.js` holds ONE function expression (the same format as `src/zod/routines`: `zod` is in scope, the run's input is its argument), and its
first line is `// <when> — <what it does>`, for example `// weekdays 09:00 — list late orders and save them`. `when` is the grammar of
`shared/schedule.js` (`parseSchedule`): `weekdays 09:00`, `daily 08:00`, `mon,wed 18:30`, `every 15 min`, `monthly on the 15th at 08:00`,
`once 2026-12-01 09:00`, `by hand`. There is no other metadata: a sibling `<id>.off` file (empty) switches it off, and each run writes
a chat session of its own (the request, then the result or the error) and a note in `state/routines/<id>.json` (`{ startedAt, finishedAt, status, result | error, session }`) when it ends. A run that was cut off leaves nothing and is simply run
again at the next tick. A routine calls another with `zod.routines.call({ name, input })`, a plain call of that file's function.

It runs in the script sandbox through the capability kernel (off / ask / allow, approval of effects, person-only rules). On the clock it runs only
the exact file the person approved (the SHA-256 of its text, kept in the vault's own store, not in the backed-up folder: a changed or restored file asks
again), and with nobody watching only capabilities set to allow: a plan with anything that needs a person does not start. The agent reaches routines with the four tools: it lists them with `files_list` (`routines`) and reads one with `files_read`, runs one with `routine_run` (asks about the changes it will make) and keeps one with `routine_save` (asks first); a routine folder is changed with `zod.routines.*` (`save`, `switch`, `remove`, `undo`).

## Who drives

- **Inside the app:** the decision engine is the only loop (journal, recovery, approval); the object is what it inspects (`capability_inspect`) and acts through (`routine_run`).
- **External agents (Claude Code, OpenCode, Codex and others):** their own loop, over the environment's files (`AGENTS.md` -> `ZOD.md`), or over MCP with the same tools.

## Security rules this relies on (all enforced outside the model)

- Programs run in the script sandbox: no fs, network, imports or eval; a call budget and time limit.
- Approval is of **effects** (what a plan would do), not of code. Every call goes through the capability kernel: validation, the person's off/ask/allow, approval, an effect record.
- Extensions are registered as capabilities (risk `exec`), so they are governed like everything else.
- Freezing the object only stops accidental replacement. The boundary is the sandbox and the host.

## Not here, on purpose

No workflow engine, tool registry of its own, plugin system, notes, memory or query language. A workflow is a function, a tool is a function, and the app's existing registry, routines and sandbox stay as they are.

## Open questions

- Test B (a real model operating the object unaided) is not run, and will not be: the owner decided no real-model testing. Everything is proven offline (unit tests, a scripted model through the real harness, real-Chrome e2e).
- A routine's effects are asked about when it runs (the card of `routine_run`), not when it is saved; saving approves the file, not its effects.
- Extensions are `lower_snake_case` ids (`code.stock_value`) because capability ids are.

See also: [[README]], [[CLAUDE]].


## The decision engine (`src/engine`)

One loop, no agent framework: **a decision model decides, the engine runs it.** Each cycle the decision model (T1: any OpenAI-compatible address; `decisionModel` / `decisionBaseUrl`, else the linked model; a second, larger tier is tried if the first cannot be reached) reads a compact **StateView** (objective, mode, budget, recent history, the last result, a shortlist of capabilities; never the transcript) and answers the way a tool-calling model does: it calls a capability, or a control tool (`finish`, `ask_person`, `write_words`, `delegate_call`, `compress_context`), or says words. The engine turns that into ONE **Decision** from a closed set (`contract.js`: observe, retrieve, act, construct, generate, evaluate, learn, compress, ask, finish), validates it, puts it through the gate (`agent/tool-authority.js`), runs it and records what came of it.

- **Two ways to ask a decision model.** A model on the provider's **Decisions API** (OpenRouter lists them with `GET /models?output_modalities=decisions`: typesafe/jev-1.16, liquid/d1.3, perplexity/pplx-decider, nvidia/nemotron-decision...) does not chat or call tools: it answers typed questions with calibrated probabilities. `engine/policy/t1-decisions.js` posts the StateView and one `choice` question (an option per shortlisted capability, plus answer / finish / ask / compress) to `POST {address}/decisions`; the probability is the decision's confidence (`decisionThreshold`: below it the person is asked). The loop itself is the decision model's: five yes/no questions ride in one request with the choice (`done`: objective met; `needs_person`; `stuck`: going in circles; `window_full`: summarise now; and `next`), so a cycle costs one round trip. For a capability with simple arguments, a closed one (an option list, or yes/no) is read as a `choice` / yes-no question, and a setting's value is asked in a second round after the setting is known (`dependsOn` / `enumsBy`); typesafe/jev-1.16 answers only `choice` and yes/no (`extract_text` / `extract_number` return 400), so free words are never asked of it. a program, a long text and anything it cannot read go to the specialist, as do words (`answer`) and working-out notes (`think`), which gets a short system prompt (the whole manual only for a program). The engine keeps only hard limits (stop, the call budget, a step repeated four times), and the state is ordered stable-first so a provider can cache its start. Any other model is asked by tool calling (`t1-model.js`). `decisionApi` (auto | decisions | chat) overrides the provider's own list.
- **Specialists are instruments.** `write_words` and `delegate_call` ask the linked model (T2) to write words, or the arguments/program of the one capability the decision model chose. Its tool calls are ignored; what it writes returns as an untrusted observation; it never decides what happens next.
- **No decision grants permission.** There is no approve verb: the gate asks the person, person-only settings stay the person's, an unattended run is refused what needs approval.
- **State is files.** `state/journal/<chat>.jsonl` is append-only (one line per entry, newline = committed, fsync after each; a torn last line is skipped). `state/journal/tasks/<id>.json` holds long work (a command, a terminal, a provider request). `state/experience/<day>.jsonl` records every decision with its outcome, the material for a benchmark. Chats stay readable text in `chats/<id>.md`.
- **Recovery** (`recover.js`, `engine-host.js resumeInterrupted`): at start, a call that never finished is recorded as interrupted and never repeated unless it only reads; a task started with abandon-on-restart is aborted ("restart") and what it left is killed; a run whose authority record survived (under six hours old) is claimed in the hub and goes on in the bubble the restart cut off.
- **Benchmark:** `bun run bench:decision -- --endpoint <url> --model <name>` scores a model on 23 decisions (gate / tool / result / finish) and reports accuracy, unusable-answer rate and latency; `--oracle` checks the cases offline. Grow `src/engine/bench-cases.js` from `state/experience`.
- **Data moved once:** `buildScripts/migrate-from-pi.mjs` archives the old Pi store (dry run first; never deletes). Delete the script once it has run.

### Components the decision model composes (`src/shared/ui-spec.js`, `ui-questions.js`)

A decision model does not write UI. It picks a **kind** from a catalog and the engine fills the props from its answers; a spec that does not fit `validateSpec` is dropped. `form`: up to 12 fields in sections (text, longtext, number, yesno, choice, multi, slider, rating, date, time); `data`: one of 11 sources (or `rows` the assistant collected) drawn by one of 8 views (stats, bars, ranked, columns, line, heat, table, list); `dashboard`: several data parts. The words (titles, labels, options) are cut from the person's own sentence at commas, "and", colons and semicolons; the model only decides structure (`composeSpec`: a plan request, then types or panels). `GET /api/ui?words=` composes one (`agent/ui-compose.js`); the `zod_ui` tool does the same for any agent, and the result is put in the chat as a ```zod-ui``` block (the control `show` of a decisions-only run makes dashboards the same way). When nobody can write a form, `formFromSchema` turns a tool's schema into one, typed in place.

### The zod tools

Beyond the four tools, the decision model's shortlist holds `zod_setting` (read a setting), `zod_set` (change one; person-only and secret settings are refused), `zod_routine`, `zod_ui` (`agent/zod-tools.js`), `zod_show` (a screen of the app in the chat, `agent/show-tool.js`), `zod_health` and `zod_tidy`, `icm_read` and `icm_note` (`agent/maintenance-tools.js`) and `connector_list`, `connector_add_server`, `connector_enable` and `connector_remove` (`connectors/manage-tools.js`), so Zod can edit itself. `tests/unit/harness-contract.test.js` keeps every call the prompt names real; `tests/unit/tool-choice.test.js` checks that a plain phrasing finds its capability. A run with `decideOnly` uses the decision tier alone (no writer model): it can run a saved routine, change a setting or show a component, and its reply is the list of what was done.
