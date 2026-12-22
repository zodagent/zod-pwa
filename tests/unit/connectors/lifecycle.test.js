// Connector/MCP lifecycle: a program that cannot start reports why and offers no tools; disabling or removing a server takes its tools away;
// a per-tool switch removes just that tool; and a masked credential sent back by the page keeps the saved value.
import { afterAll, expect, test } from 'bun:test'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const was = { ZOD_CONNECTORS_DIR: process.env.ZOD_CONNECTORS_DIR }
process.env.ZOD_CONNECTORS_DIR = mkdtempSync(join(tmpdir(), 'zod-mcp-life-'))
const mcp = await import('../../../src/server/connectors/mcp-client.js')
const ECHO = join(import.meta.dir, '../../fixtures/mcp-echo-server.js')
const ID = `life-${process.pid}`
const ids = []
let echoId = ''
afterAll(() => {
  for (const id of ids) {
    try {
      mcp.removeServer(id)
    } catch {
      /* already gone */
    }
  }
  mcp.stopMcp()
})
const waitFor = async (fn, ms = 15000) => {
  for (let i = 0; i < ms / 100; i++) {
    const v = fn()
    if (v) return v
    await Bun.sleep(100)
  }
  return fn()
}

test('a server that cannot start is an error with a reason, and offers no tools', async () => {
  const cfg = await mcp.saveServer({
    id: `${ID}-bad`,
    name: 'Broken',
    transport: 'stdio',
    command: '/no/such/zod-program',
    args: [],
  })
  ids.push(cfg.id)
  const s = mcp.mcpStatus().find((x) => x.id === cfg.id)
  expect(s.status).toBe('error')
  expect(s.error).toMatch(/could not start|not found|ENOENT|cannot find the path|no such file/i)
  expect(s.tools).toEqual([])
  expect(mcp.connectedTools().some((t) => t.server === cfg.id)).toBe(false)
})

test('a working server is connected, disabling it removes its tools, and enabling it brings them back', async () => {
  const cfg = await mcp.saveServer({
    id: `${ID}-echo`,
    name: 'Echo',
    transport: 'stdio',
    command: process.execPath,
    args: [ECHO],
  })
  ids.push(cfg.id)
  echoId = cfg.id
  const on = await waitFor(() => mcp.mcpStatus().find((x) => x.id === cfg.id && x.status === 'connected'))
  expect(on.tools.map((t) => t.name).sort()).toEqual(['add', 'echo'])
  expect(
    mcp
      .connectedTools()
      .filter((t) => t.server === cfg.id)
      .map((t) => t.tool.name)
      .sort(),
  ).toEqual(['add', 'echo'])

  mcp.updateFlags(cfg.id, { enabled: false })
  expect(mcp.connectedTools().some((t) => t.server === cfg.id)).toBe(false)
  expect(mcp.mcpStatus().find((x) => x.id === cfg.id)).toMatchObject({
    enabled: false,
    status: 'disconnected',
    tools: [],
  })

  mcp.updateFlags(cfg.id, { enabled: true })
  const back = await waitFor(() => mcp.connectedTools().filter((t) => t.server === cfg.id).length === 2)
  expect(back).toBe(true)
})

test('a per-tool switch removes exactly that tool, and a masked credential keeps its saved value', async () => {
  const cfg = mcp.listConfigs().find((x) => x.id === echoId)
  mcp.setToolPolicy(cfg.id, { echo: 'off' })
  expect(
    mcp
      .connectedTools()
      .filter((t) => t.server === cfg.id)
      .map((t) => t.tool.name),
  ).toEqual(['add'])
  expect(
    mcp
      .mcpStatus()
      .find((x) => x.id === cfg.id)
      .tools.find((t) => t.name === 'echo').policy,
  ).toBe('off')

  const saved = await mcp.saveServer({
    id: `${ID}-secret`,
    name: 'Secret',
    transport: 'stdio',
    command: '/no/such/zod-program',
    env: { API_TOKEN: 's3cret-value' },
  })
  ids.push(saved.id)
  expect(mcp.listConfigs().find((x) => x.id === saved.id).env.API_TOKEN).toBe('s3cret-value')
  const again = await mcp.saveServer(
    { id: saved.id, name: 'Secret', transport: 'stdio', command: '/no/such/zod-program', env: { API_TOKEN: '••••' } },
    { replaceId: saved.id },
  )
  expect(mcp.listConfigs().find((x) => x.id === again.id).env.API_TOKEN).toBe('s3cret-value')
  // the status the window reads never contains the value
  expect(JSON.stringify(mcp.mcpStatus())).not.toContain('s3cret-value')
})

test('removing a server removes its configuration and its tools', async () => {
  const cfg = mcp.listConfigs().find((x) => x.id === echoId)
  mcp.removeServer(cfg.id)
  expect(mcp.listConfigs().some((x) => x.id === cfg.id)).toBe(false)
  expect(mcp.connectedTools().some((t) => t.server === cfg.id)).toBe(false)
})

afterAll(() => {
  for (const [k, v] of [['ZOD_CONNECTORS_DIR', was.ZOD_CONNECTORS_DIR]]) {
    if (v === undefined) delete process.env[k]
    else process.env[k] = v
  }
})
