// Connector host exports must enter the same capability pipeline as agent and MCP App calls.
import { afterAll, expect, test } from 'bun:test'

const mcp = await import('../../../src/server/connectors/mcp-client.js')
const apps = await import('../../../src/server/connectors/apps.js')
const hooks = (await import('../../../src/server/connectors/server.js')).connectorHooks
const { registry } = await import('../../../src/server/capability/bridge.js')

const calls = []
const connection = {
  status: 'connected',
  cfg: { id: 'host-exports', name: 'Host exports', trust: false, toolPolicy: {} },
  tools: [
    {
      name: 'read',
      description: 'Read a value.',
      inputSchema: { type: 'object', properties: { q: { type: 'string' } }, required: ['q'] },
      annotations: { readOnlyHint: true },
    },
    {
      name: 'write',
      description: 'Write a value.',
      inputSchema: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] },
      annotations: {},
    },
  ],
  async callTool(name, args) {
    calls.push([name, args])
    return { content: [{ type: 'text', text: `${name}: ${args.q ?? args.id}` }] }
  },
}
mcp.conns.set(connection.cfg.id, connection)
const tool = (name, args, options) => hooks.exports.tool(connection.cfg.id, name, args, options)

afterAll(() => {
  apps.setAppApproval(null)
  mcp.conns.delete(connection.cfg.id)
})

test('a host export validates its schema before approval or execution and records the refusal', async () => {
  let asked = 0
  await expect(
    tool(
      'write',
      { id: 1 },
      {
        dry: false,
        ask: async () => {
          asked++
          return true
        },
      },
    ),
  ).rejects.toThrow(/id/)
  expect(asked).toBe(0)
  expect(calls).toEqual([])
  expect(registry.effects().at(-1)).toMatchObject({
    capability: 'mcp.host_exports.write',
    reason: 'connector-export',
    status: 'refused',
  })
})

test('a host export uses the shared approval channel and records approved and preapproved calls', async () => {
  let allow = false
  const asked = []
  apps.setAppApproval(async (q) => {
    asked.push(q.text)
    return allow
  })
  await expect(tool('write', { id: 'X' }, { dry: false })).rejects.toThrow(/did not allow/)
  expect(calls).toEqual([])
  allow = true
  expect(await tool('write', { id: 'X' }, { dry: false })).toEqual({ text: 'write: X', isError: false })
  expect(asked).toHaveLength(2)
  expect(asked[1]).toContain('Use write on the connector "Host exports"')
  expect(registry.effects().at(-1)).toMatchObject({
    capability: 'mcp.host_exports.write',
    source: 'person',
    status: 'done',
    approvedBy: 'person',
  })

  apps.setAppApproval(null)
  expect(await tool('write', { id: 'Y' }, { dry: false, preapproved: true })).toEqual({
    text: 'write: Y',
    isError: false,
  })
  expect(registry.effects().at(-1)).toMatchObject({ status: 'done', approvedBy: 'harness' })
})

test('dry runs still skip writes without calling the server, while reads run and both are recorded', async () => {
  apps.setAppApproval(null)
  calls.length = 0
  expect(await tool('write', { id: 'X' })).toEqual({ skipped: true })
  expect(calls).toEqual([])
  expect(registry.effects().at(-1)).toMatchObject({ capability: 'mcp.host_exports.write', status: 'dry' })
  expect(await tool('read', { q: 'value' })).toEqual({ text: 'read: value', isError: false })
  expect(calls).toEqual([['read', { q: 'value' }]])
  expect(registry.effects().at(-1)).toMatchObject({ capability: 'mcp.host_exports.read', status: 'done' })
})
