// ── Every connector, in one list ──────────────────────────────────────────────────────────────────────────────────────────────
// What Zod can do beyond its core is reached through an MCP server: a program Zod starts or an address it calls. The Connectors page
// and the agent both read this list. (The parts of Zod itself - Routines, Learning, Messaging... - are not connectors.)

import * as mcp from './mcp-client.js'

export const everything = () => mcp.mcpStatus().map((s) => ({ ...s, kind: s.source ? 'repo' : 'server' }))
