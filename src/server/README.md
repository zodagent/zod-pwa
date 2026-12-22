# src/server

A thin host: it serves the canvas and the event stream, reads and writes files for it, drives the decision engine (`src/engine`, the one engine) with the tool gate in front, runs the sandbox and the routine clock, talks MCP, and holds the desktop shell and backup.

- Reads/writes: the data folder, through `hub/files-api.js` (the canvas) and `agent/files-tools.js` (the model). Contract: [[CONTRACT]].
- The writer model has four tools: files_list, files_read, routine_run, routine_save; the decision model also has `zod_setting`, `zod_set`, `zod_routine`, `zod_ui` (`agent/zod-tools.js`). Everything else is a routine (a file in `routines/`, [[src/zod/README]]) calling a capability.
- `GET /api/ui` and `/api/colors` are answered by `agent/make-answer.js` (what a decision model composes: a form, a view of the person's data, a theme); sub-agents can run on the decision model alone (`agent.decide`, `agent/subagent.js`).
- Approvals, person-only rules and the sandbox are code here (`capability/`, `agent/tool-authority.js`), never instructions.

See also: [[README]], [[src/client/README]].
