# Instructions for AI agents working in this repo

## Shipping a change (read this before you commit, push or release)

One command does it all; do not hand-run version bumps, tags, uploads or `git push` for a release:

```bash
bun run ship patch "what changed, in a sentence | another bullet"        # content update: every installed app updates by itself
bun run ship minor "what changed" --shell                                # full release: only when the native shell changed
bun run ship patch "..." --dry                                           # preview: version, files, commit message; changes nothing
```

* `ship` runs the checks, bumps the version, writes the CHANGELOG section (the summary becomes the release notes and the in-app update card), commits with a detailed message, rebases and pushes, publishes, and confirms GitHub serves the new version. Details and the why: [[RELEASING]].
* **Run it only when the user asks to ship, release or "push all".** It publishes to every installed app. Plain "commit"/"push" without a release: `bun run push:all "detailed message"` (it never pushes `v*` tags: those start a full release build on GitHub and only `ship --shell` creates them; never run `git push --tags` or `push:all:tags`).
* Write the summary for the person who sees the update card: plain words, what they get. Use ` | ` between bullets.
* Nothing is built on GitHub (free plan: a small Actions allowance; CI is one small Linux job). Do not add build jobs, matrices or tag-triggered workflows. The Mac and Windows shells cannot be built from Linux (Electrobun builds for its own host): after a `--shell` ship, a Mac and a Windows computer run `git pull && bun run release`.
* Use `--shell` only when `electrobun.config.ts`, the tray, icons, the installer or a native call changed (the code needs a newer shell). Everything else is a content update.
* Run it on the Linux release machine: it needs `~/.zod/content-signing.pem` and `~/.zod/content-encryption.key`. Never commit those or print them.
* A version only reaches an app if it is higher than the one installed: never publish a different build under a version number that is already out.
* Commit messages: a clear first line, then what changed, which files and why, how it was checked, and what was NOT verified. (`ship` writes this; with `push:all` write it yourself.)

## Where the data is

One visible tree under `ZOD_DATA_DIR` (default `~/.zodagent`; a throwaway server or a test sets it, and only it): `workspace/` (what a person reads: chats, routines, runs, scripts, `settings.json`, `notifications/`; backed up), `state/` (small bookkeeping files, one folder per kind, readable names; backed up), and `locks/`. Everything that is not for other programs lives outside this folder, in the private config folder (`~/.config/zod`, `core/data-root.js`: `ZOD_CONFIG_DIR` overrides it): `secrets/` (every key, token and credential), `decisions/` (the approvals and run authority that say what may run) and `agent/` (the chats' readable text). It is never backed up as secrets, never opened as a project and never touched by a restore. The data folder also holds `ZOD.md` (a mirror of the prompt), `AGENTS.md` and `CLAUDE.md`, so any agent can enter it. There is no database, no key-value layer and no migration: a file is written whole (atomic rename) and read as it is; a write that reads first takes a lock (`core/files.js`). To store something new, write a small file in `state/<kind>/` (or a readable note in `workspace/`); a secret goes in the config folder's `secrets/` and in nothing a backup takes. Never hand-write secrets into `workspace/` or `state/`: the backup refuses a file that holds a credential.

A build reads only what it writes. When the layout changes it is a breaking change: carry the owner's data over once with a throwaway script (dry run first, never deleting the old files, an archive taken before anything is removed), and delete the script when it is done.

## Checks (run by `ship`, run them yourself while working)

`bunx biome ci`, `bun run check:size` (file-size ratchet: files over 600 lines may not grow), `bun run check:safety` (leak/security/lint-debt ratchet: counts may not grow; `-- --update` only after a real clean-up), `bun run check:types`, `bunx knip`, `bun test tests/unit`, `bun run test:e2e`.

## Running things safely

* The user's live vaults run on ports 8790-8999. Throwaway servers use 19000+ with `ZOD_DATA_DIR` pointing at a temp folder; read the real port from the log line and never write through a port you have not proven is yours.
* Do not make live model calls to prove a fix: use unit tests and a real Chrome (tests/e2e).
* Do not stop processes with a pattern that can match your own shell; list PIDs first and kill by explicit PID.
* Never enter the user's passwords or credentials anywhere.

## Playbook, pitfalls and how to prove an update works

The full playbook (what to do in each situation, how to test an update on an isolated copy, the file map, pitfalls we already hit) is in [[README]] under "Working in this repo, and why". Two pitfalls worth repeating: `bunx electrobun <anything>` runs a dev build and re-creates the dev app and launcher entry; and never kill processes with a `pgrep -f` pattern that can match your own shell.

See also: [[README]], [[RELEASING]], [[SECURITY]], [[CONTRACT]].
