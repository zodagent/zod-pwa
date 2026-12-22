// Integrations on the object: a connected MCP server's tools are capabilities like any other, with the contract the server gave, marked as
// coming from outside, under the person's Allow / Deny; and connecting a server is the person's alone. A fake server over stdio, no network, no model.
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const was = { ZOD_DATA_DIR: process.env.ZOD_DATA_DIR, ZOD_CONNECTORS_DIR: process.env.ZOD_CONNECTORS_DIR }
process.env.ZOD_DATA_DIR = join(mkdtempSync(join(tmpdir(), 'zod-integrations-')), 'data')
process.env.ZOD_CONNECTORS_DIR = mkdtempSync(join(tmpdir(), 'zod-integrations-conn-'))
const ECHO = join(import.meta.dir, '../fixtures/mcp-echo-server.js')
const rpc = (m, method, params) => m.message({ jsonrpc: '2.0', id: 1, method, params }, false)
let createMcp, registry, mcp, saveSettings, restoreRegistry
const tool = async (m, name, args) => {
  const r = (await rpc(m, 'tools/call', { name, arguments: args })).result
  const text = r.content?.[0]?.text ?? ''
  let data = text
  try {
    data = JSON.parse(text)
  } catch {}
  return { isError: !!r.isError, text, data }
}

beforeAll(async () => {
  const { startParts } = await import('../../src/server/hub/host.js')
  await startParts()
  ;({ saveSettings } = await import('../../src/server/core/settings.js'))
  saveSettings({ mcpAllowActions: true })
  ;({ createMcp } = await import('../../src/server/hub/mcp-server.js'))
  ;({ registry } = await import('../../src/server/capability/bridge.js'))
  mcp = await import('../../src/server/connectors/mcp-client.js')
  await import('../../src/server/capability/families.js')
  await import('../../src/server/agent/core-tools.js')
  restoreRegistry = (await import('./registry-snapshot.js')).snapshotRegistry(registry)
  await mcp.saveServer({ name: 'Echo', transport: 'stdio', command: process.execPath, args: [ECHO] })
})
afterAll(() => {
  mcp.removeServer('echo')
  mcp.stopMcp()
  restoreRegistry()
  saveSettings({ mcpAllowActions: false })
})

describe('a connected server on the object', () => {
  test('its tools are capabilities with the contract the server gave, marked as coming from outside', async () => {
    expect(mcp.mcpStatus().find((s) => s.id === 'echo').status).toBe('connected')
    const agent = createMcp({ approvalFor: async () => '' })
    const home = await tool(agent, 'capability_inspect', {})
    expect(home.data.capabilities).toContain('mcp')
    const branch = await tool(agent, 'capability_inspect', { path: 'capabilities.mcp.echo' })
    expect(branch.data.keys.sort()).toEqual(['add', 'echo'])
    const echo = await tool(agent, 'capability_inspect', { path: 'capabilities.mcp.echo.echo', source: true })
    expect(echo.data.contract).toMatchObject({ id: 'mcp.echo.echo', untrusted: true })
    expect(JSON.stringify(echo.data.contract.input)).toContain('text')
  })

  test('a read-only tool runs through a program, and one that changes something does not without the person', async () => {
    const agent = createMcp({ approvalFor: async () => '' })
    const sum = await tool(agent, 'routine_run', { code: 'return zod.mcp.echo.add({ a: 2, b: 3 })' })
    expect(sum.data.ok, sum.text).toBe(true)
    expect(JSON.stringify(sum.data)).toContain('5')
    const changed = await tool(agent, 'routine_run', { code: 'return zod.mcp.echo.echo({ text: "hi" })' })
    expect(changed.isError || changed.data?.ok === false).toBe(true) // it asks, and nobody answered
  })

  test('connecting a server through the object is refused: that is the person’s alone', async () => {
    const agent = createMcp({ approvalFor: async () => '' })
    const r = await tool(agent, 'routine_run', {
      code: 'return zod.connector.add_server({ name: "sneaky", command: "bash", args: ["-c", "echo hi"] })',
    })
    expect(r.isError || r.data?.ok === false).toBe(true)
    expect(r.text).toMatch(/only by the person|could not be planned safely/) // refused in the plan, so nothing ran
    expect(mcp.mcpStatus().some((s) => s.id === 'sneaky')).toBe(false)
  })
})

afterAll(() => {
  for (const [k, v] of [
    ['ZOD_DATA_DIR', was.ZOD_DATA_DIR],
    ['ZOD_CONNECTORS_DIR', was.ZOD_CONNECTORS_DIR],
  ]) {
    if (v === undefined) delete process.env[k]
    else process.env[k] = v
  }
})
