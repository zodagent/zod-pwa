// Zod as an MCP server: the harness's meta tools and the routines, reads that just work, and changes gated by Zod itself.
import { afterAll, beforeAll, expect, test } from 'bun:test'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const was = { ZOD_DATA_DIR: process.env.ZOD_DATA_DIR }
process.env.ZOD_DATA_DIR = join(mkdtempSync(join(tmpdir(), 'zod-mcp-')), 'data')
const { startParts } = await import('../../src/server/hub/host.js')
const { createMcp, mcpAllow } = await import('../../src/server/hub/mcp-server.js')
const { saveSettings } = await import('../../src/server/core/settings.js')
const { createRegistry, defineCapability } = await import('../../src/shared/capability/kernel.js')
const { PROGRAM_FIRST_PROMPT } = await import('../../src/server/agent/prompt-rules.js')

const registry = createRegistry()
const world = { drafts: [], reads: 0 }
const rpc = (m, method, params, remote = false) => m.message({ jsonrpc: '2.0', id: 1, method, params }, remote)
const call = async (m, name, args, remote) => (await rpc(m, 'tools/call', { name, arguments: args }, remote)).result

beforeAll(async () => {
  await startParts()
  registry.add(
    defineCapability({
      id: 'zm.list',
      summary: 'List the mcp test things.',
      input: {},
      risk: 'read',
      run: () => {
        world.reads++
        return ['a', 'b']
      },
    }),
    { replace: true },
  )
  registry.add(
    defineCapability({
      id: 'zm.draft',
      summary: 'Draft an mcp test thing.',
      input: { to: 'string' },
      risk: 'write',
      confirm: (a) => `Draft ${a.to}`,
      run: (a) => {
        world.drafts.push(a.to)
        return { ok: true }
      },
    }),
    { replace: true },
  )
})
afterAll(() => {
  saveSettings({ mcpAllowActions: false })
})

const approval = async (name, args) => (name === 'capability_do' ? `Do ${args.id}` : '')
const mcp = (ask) => createMcp({ approvalFor: approval, ask, reg: registry })

test('it offers the meta tools, the routines and the plugins, and says what it is', async () => {
  const m = mcp()
  const init = (await rpc(m, 'initialize', {})).result
  expect(init.serverInfo.name).toBe('zod')
  expect(init.instructions).toBe(PROGRAM_FIRST_PROMPT)
  expect(init.instructions).toContain('routine_run')
  const names = (await rpc(m, 'tools/list')).result.tools.map((t) => t.name)
  for (const n of ['capability_find', 'capability_do', 'routine_run']) expect(names).toContain(n)
  expect(names).not.toContain('zod_run') // the older language is gone
  expect((await rpc(m, 'nope')).error.code).toBe(-32601)
})

test('a read just works, from anywhere', async () => {
  const r = await call(mcp(), 'capability_find', { text: 'mcp test things' }, true)
  expect(JSON.stringify(r)).toContain('zm.list')
})

test('a change needs the switch, a local caller and the person’s answer in Zod', async () => {
  const args = { id: 'zm.draft', args: { to: 'ada' } }
  saveSettings({ mcpAllowActions: false })
  expect(mcpAllow()).toBe(false)
  expect(
    (
      await call(
        mcp(async () => true),
        'capability_do',
        args,
      )
    ).isError,
  ).toBe(true) // the switch is off
  saveSettings({ mcpAllowActions: true })
  expect(
    (
      await call(
        mcp(async () => true),
        'capability_do',
        args,
        true,
      )
    ).content[0].text,
  ).toContain('only read')
  expect((await call(mcp(), 'capability_do', args)).content[0].text).toContain('approval in Zod')
  expect((await call(mcp(), 'capability_do', { ...args, confirm: true })).isError).toBe(true)
  expect(
    (
      await call(
        mcp(async () => false),
        'capability_do',
        args,
      )
    ).isError,
  ).toBe(true)
  expect(world.drafts).toEqual([])
  const done = await call(
    mcp(async () => true),
    'capability_do',
    args,
  )
  expect(done.isError).toBeFalsy()
  expect(world.drafts).toEqual(['ada'])
  expect(registry.effects(1)[0]).toMatchObject({ capability: 'zm.draft', source: 'mcp', status: 'done' })
})

test('with the switch and Auto both on, a local change runs with no card; a remote one still only reads', async () => {
  const args = { id: 'zm.draft', args: { to: 'grace' } }
  saveSettings({ mcpAllowActions: true, yolo: true })
  const asked = []
  const done = await call(
    mcp(async (a) => {
      asked.push(a.text)
      return false
    }),
    'capability_do',
    args,
  )
  expect(done.isError).toBeFalsy()
  expect(asked).toEqual([])
  expect(world.drafts).toContain('grace')
  expect((await call(mcp(), 'capability_do', args, true)).content[0].text).toContain('only read')
  saveSettings({ mcpAllowActions: false, yolo: false })
})

test('an ordinary tool call enters the kernel and records its MCP source', async () => {
  saveSettings({ mcpAllowActions: true })
  const ran = await call(
    mcp(async () => true),
    'routine_run',
    { code: 'return 41 + 1' },
  )
  expect(ran.isError, ran.content[0].text).toBeFalsy()
  expect(registry.effects(1)[0]).toMatchObject({ capability: 'routine.run', source: 'mcp', status: 'done' })
})

test('direct and routed MCP scripts execute only their exact approved plans', async () => {
  saveSettings({ mcpAllowActions: true })
  const code = (to) =>
    `const rows = await zod.zm.list(); await zod.zm.draft({ to: ${JSON.stringify(to)} }); return rows.length`
  const asks = []
  const yes = async ({ text }) => {
    asks.push(text)
    return true
  }
  world.reads = 0
  world.drafts.length = 0
  const direct = await call(mcp(yes), 'routine_run', { code: code('mcp-direct') })
  expect(direct.isError, direct.content[0].text).toBeFalsy()
  expect(JSON.parse(direct.content[0].text)).toMatchObject({ ok: true, value: 2 })
  expect(asks[0]).toContain('Draft mcp-direct')
  expect(world.reads).toBe(2)
  expect(world.drafts).toEqual(['mcp-direct'])
  expect(registry.effects().findLast((effect) => effect.capability === 'zm.draft')).toMatchObject({
    source: 'mcp',
    approvedBy: 'harness',
  })

  world.reads = 0
  world.drafts.length = 0
  const routed = await call(mcp(yes), 'capability_do', { id: 'routine.run', args: { code: code('mcp-routed') } })
  expect(routed.isError, routed.content[0].text).toBeFalsy()
  expect(JSON.parse(routed.content[0].text)).toMatchObject({ ok: true, value: 2 })
  expect(asks.at(-1)).toContain('Draft mcp-routed')
  expect(world.reads).toBe(2)
  expect(world.drafts).toEqual(['mcp-routed'])

  const denied = await call(
    mcp(async () => false),
    'routine_run',
    { code: code('never') },
  )
  expect(denied.isError).toBe(true)
  expect(world.drafts).toEqual(['mcp-routed'])
  world.reads = 0
  const remote = await call(mcp(yes), 'routine_run', { code: code('remote') }, true)
  expect(remote.content[0].text).toContain('only read')
  expect(world.reads).toBe(0)
  expect(world.drafts).toEqual(['mcp-routed'])
})

afterAll(() => {
  for (const [k, v] of [['ZOD_DATA_DIR', was.ZOD_DATA_DIR]]) {
    if (v === undefined) delete process.env[k]
    else process.env[k] = v
  }
})
