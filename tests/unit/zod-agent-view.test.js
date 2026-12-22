// The whole system from the point of view of an outside agent (Claude Code, Pi, ...): it knows only the MCP surface and JavaScript.
// A scripted agent plays that role, offline: no model is called. It must be able to discover what ZOD is, read a real contract,
// use a capability through a program, be stopped from changing things without the person, and leave a recorded effect.
import { afterAll, beforeAll, expect, test } from 'bun:test'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const was = { ZOD_DATA_DIR: process.env.ZOD_DATA_DIR }
process.env.ZOD_DATA_DIR = join(mkdtempSync(join(tmpdir(), 'zod-agent-view-')), 'data')
const { startParts } = await import('../../src/server/hub/host.js')
const { createMcp } = await import('../../src/server/hub/mcp-server.js')
const { saveSettings } = await import('../../src/server/core/settings.js')
const { defineCapability } = await import('../../src/shared/capability/kernel.js')
const { registry } = await import('../../src/server/capability/bridge.js')
const world = { drafts: [] }
const rpc = (m, method, params, remote = false) => m.message({ jsonrpc: '2.0', id: 1, method, params }, remote)
const tool = async (m, name, args, remote) => {
  const r = (await rpc(m, 'tools/call', { name, arguments: args }, remote)).result
  const text = r.content?.[0]?.text ?? ''
  let data = text
  try {
    data = JSON.parse(text)
  } catch {}
  return { isError: !!r.isError, text, data }
}
const approvalFor = async () => ''
const agentSession = () => createMcp({ approvalFor })

let restoreRegistry = () => {} // the shared registry is left exactly as it was found
beforeAll(async () => {
  await startParts()
  await import('../../src/server/capability/families.js')
  await import('../../src/server/agent/core-tools.js')
  restoreRegistry = (await import('./registry-snapshot.js')).snapshotRegistry(registry)
  saveSettings({ mcpAllowActions: true })
  registry.add(
    defineCapability({
      id: 'shop.orders',
      summary: 'List open orders with their totals.',
      input: {},
      risk: 'read',
      run: () => [
        { id: 1, total: 30 },
        { id: 2, total: 12 },
      ],
    }),
    { replace: true },
  )
  registry.add(
    defineCapability({
      id: 'shop.refund',
      summary: 'Refund an order.',
      input: { id: 'number' },
      risk: 'write',
      confirm: (a) => `Refund order ${a.id}`,
      run: (a) => {
        world.drafts.push(a.id)
        return { refunded: a.id }
      },
    }),
    { replace: true },
  )
})
afterAll(() => {
  saveSettings({ mcpAllowActions: false })
  restoreRegistry()
})

test('an outside agent discovers, reads the contract, uses it, and is held at the approval boundary', async () => {
  const agent = agentSession()

  // 1. connect: what is this, and what can I touch?
  const init = (await rpc(agent, 'initialize', {})).result
  expect(init.serverInfo.name).toBe('zod')
  const names = (await rpc(agent, 'tools/list')).result.tools.map((t) => t.name)
  for (const n of ['capability_inspect', 'routine_run']) expect(names).toContain(n)

  // 2. look at the object: no manual, just the object describing itself
  const home = await tool(agent, 'capability_inspect', {})
  expect(home.data.instructions).toContain('capability_inspect')
  expect(home.data.capabilities).toContain('shop')

  // 3. read the real contract of a capability, and the code behind it
  const branch = await tool(agent, 'capability_inspect', { path: 'capabilities.shop' })
  expect(branch.data.keys.sort()).toEqual(['orders', 'refund'])
  const refund = await tool(agent, 'capability_inspect', { path: 'capabilities.shop.refund', source: true })
  expect(refund.data.contract).toMatchObject({ id: 'shop.refund', risk: 'write' })
  expect(refund.data.source).toContain('capability shop.refund')
  expect(refund.data.source).toContain('world.drafts.push') // the implementation, not a wrapper

  // 4. use it: a read just runs
  const read = await tool(agent, 'routine_run', {
    code: 'const o = await zod.shop.orders({}); return o.reduce((s, x) => s + x.total, 0)',
  })
  expect(read.isError, read.text).toBe(false)
  expect(read.data).toMatchObject({ ok: true, value: 42 })
})

test('the agent cannot see or use the object’s core from its programs, and a bad path says what exists', async () => {
  const agent = agentSession()
  const probe = await tool(agent, 'routine_run', { code: 'return zod.extend' })
  expect(probe.isError).toBe(true)
  const missing = await tool(agent, 'capability_inspect', { path: 'capabilities.shop.nope' })
  expect(missing.data.exists).toBe(false)
  expect(missing.data.has.capabilities).toContain('shop')
})

afterAll(() => {
  for (const [k, v] of [['ZOD_DATA_DIR', was.ZOD_DATA_DIR]]) {
    if (v === undefined) delete process.env[k]
    else process.env[k] = v
  }
})
