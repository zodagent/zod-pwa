# Contributing

Zod is one self-describing object (`src/zod/`) and a small app to use it. Keep it that way: **if the object can handle a thing,
it should not become its own subsystem.**

## Where a change goes

| You want to… | Do this |
| --- | --- |
| Give Zod a new ability | A capability on the object (`src/zod/registry.js` exposes the capability registry). Declare its risk; the host enforces it. |
| Add a program | An extension: one sandboxed program, `code.<id>`, through `zod.extend`. No new plugin system. |
| Add a workspace | `zod.vaults.create(name)`. A vault is a full Zod object, not a server. |
| Add a page | Draw it in `src/client/three/wall/` and name it in `src/shared/pages.js` so the agent can open it. |
| Change what the agent is told | `src/zod/prompt.js` (it is bounded: depth and a character budget). |
| Store something new | A small readable file: `state/<kind>/` for bookkeeping, `workspace/` for what a person reads, `private/` for a secret (see CLAUDE.md, "Where the data is"). No database, no migration. |
| Add a domain | It does not go in core. A domain is an MCP connector or an extension. |

## Ground rules

- Plain JS ESM. No new framework, no state library.
- Comments say why, not what. Keep files under 600 lines (`bun run check:size`).
- Checks must stay green: `bun run check`, `bun run test:unit`, and `bun run test:e2e` for anything the canvas draws.
- Never print or commit anything under `~/.zod/`. Releases go through `bun run ship` only (see [[RELEASING]]).
- Throwaway servers use ports 19000+ with their own `HOME` and data folder; the real app uses 8790-8999.

See also: [[CODE_OF_CONDUCT]], [[SECURITY]], [[CLAUDE]].
