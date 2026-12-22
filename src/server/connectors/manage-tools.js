// ── connector_list, connector_add_server, connector_enable, connector_remove: the agent looks after the connectors ───────────────────────────
// Every prompt and note said "use connector_add_server" and none of these tools existed, so an agent asked to connect Notion could only say it could not. Adding a
// server (it may be a program run on this computer, or an address that then receives what the agent sends it) is the person's to answer every time, whatever
// mode is on (shared/person-only.js: connector.add_server); the rest asks like any change.
import { defineTool, Type } from '../../engine/define.js'
import { mcpStatus, removeServer, saveServer, updateFlags } from './mcp-client.js'

const text = (value, isError = false) => ({
  output: [{ type: /** @type {const} */ ('text'), text: typeof value === 'string' ? value : JSON.stringify(value) }],
  isError,
})
const brief = (c) => ({
  id: c.id,
  name: c.name,
  enabled: c.enabled !== false,
  status: c.status,
  error: c.error || '',
  trust: !!c.trust,
  tools: (c.tools || []).length,
  how: c.transport === 'stdio' ? `${c.command || ''} ${c.args || ''}`.trim() : c.url || '',
})

export const connectorTools = () => [
  defineTool({
    name: 'connector_list',
    replay: 'safe',
    description:
      'The connected apps (MCP servers): id, name, whether it is on, whether it is connected, any error and how many tools it gives. Look here before adding one.',
    parameters: Type.Object({}),
    async execute() {
      return text({ connectors: mcpStatus().map(brief) })
    },
  }),
  defineTool({
    name: 'connector_add_server',
    description:
      'Connect an app such as Notion or Slack (an MCP server): a program Zod starts (name, command, args) or an address (name, url). The person is always asked, because a program runs on this computer and an address receives what you send it. Look at connector_list first so the same one is not added twice.',
    parameters: Type.Object({
      name: Type.String(),
      command: Type.Optional(Type.String({ description: 'the program, for example npx' })),
      args: Type.Optional(Type.String({ description: 'its arguments, one string' })),
      url: Type.Optional(Type.String({ description: 'the address, for a server that is online' })),
      env: Type.Optional(Type.Record(Type.String(), Type.String())),
      headers: Type.Optional(Type.Record(Type.String(), Type.String())),
      description: Type.Optional(Type.String()),
    }),
    async execute(a) {
      if (!a.command && !a.url)
        return text({ error: 'say how to reach it: a command (a program) or a url (an address)' }, true)
      try {
        const cfg = await saveServer({ ...a, enabled: true, trust: false })
        const now = mcpStatus().find((c) => c.id === cfg.id)
        return text({
          ok: true,
          ...brief(now || cfg),
          note: 'It starts untrusted: each tool asks until the person trusts it or sets a tool to allow.',
        })
      } catch (e) {
        return text({ error: String(e?.message || e) }, true)
      }
    },
  }),
  defineTool({
    name: 'connector_enable',
    description:
      'Switch a connected app on or off: { id, enabled }. Off disconnects it and takes its tools away until it is switched on again.',
    parameters: Type.Object({ id: Type.String(), enabled: Type.Boolean() }),
    async execute({ id, enabled }) {
      try {
        const c = updateFlags(String(id), { enabled: !!enabled })
        return text({ ok: true, id: c.id, enabled: c.enabled !== false })
      } catch (e) {
        return text({ error: String(e?.message || e) }, true)
      }
    },
  }),
  defineTool({
    name: 'connector_remove',
    description:
      'Take a connected app away for good (its settings are deleted): { id }. Switch it off with connector_enable instead when it may come back.',
    parameters: Type.Object({ id: Type.String() }),
    async execute({ id }) {
      try {
        removeServer(String(id))
        return text({ ok: true, removed: String(id) })
      } catch (e) {
        return text({ error: String(e?.message || e) }, true)
      }
    },
  }),
]
