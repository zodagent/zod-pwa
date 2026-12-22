// ── Connected MCP servers, on the capability kernel ──────────────────────────────────────────────────────────────────────────────
// An MCP server's tool becomes a capability whose risk is what the server's own hints say (read-only, destructive, open-world; silence
// is a write, so it asks). The rules that used to sit in the connectors hook are the kernel's decision now:
//   the tool's own setting for it (Connectors: allow / ask)  wins        a trusted server's tools ask no one       a read-only tool never asks
//   anything else asks, with the sentence "Use <tool> on the connector "<server>" with <arguments>"
// The server's tool list changes while Zod runs, so the registry follows it: a tool that left is dropped, one that came is declared.
import { fromMcp } from '../../shared/capability/kernel.js'
import { serverOfTool } from '../connectors/mcp-client.js'
import { govern, registry } from './bridge.js'

// a connected tool's capability, from what mcp-client.connectedTools() says about it ({ server, serverName, trust, policy, tool, agentName })
const capOf = (t) =>
  fromMcp({
    server: t.server,
    serverName: t.serverName,
    tool: t.tool,
    toolName: t.agentName,
    trusted: !!t.trust,
    call: async () => undefined,
  })

/** Everything a declaration says except how to run it: what `govern` needs to wrap the tool as it already is. */
const optsOf = (t) => {
  const { run: _run, input: _input, ...rest } = capOf(t)
  return { ...rest, override: () => t.policy || '' }
}

/** Drop the capabilities of tools that are not connected any more. `connected` is mcp-client.connectedTools(). */
export function pruneMcp(connected, reg = registry) {
  const live = new Set(connected.map((t) => capOf(t).id))
  for (const cap of reg.list({ prefix: 'mcp.' })) if (!live.has(cap.id)) reg.remove(cap.id)
}

/** The server's tool as the model gets it, now declared and recorded; its own schema, text and zod-block handling are untouched. */
export const governMcp = (t, tool, reg = registry) => govern(tool, optsOf(t), reg)

/** The card's sentence for a call to a connected server's tool, or '' when it needs no one: the connectors hook's approvalFor. */
export function mcpApproval(name, args = {}, hit = serverOfTool(name), reg = registry) {
  if (!hit) return ''
  const d = reg.decide(capOf(hit), args, { override: hit.policy || '' })
  return d.do === 'ask' ? d.text : ''
}
