import { describe, expect, test } from 'bun:test'
import { createRegistry, defineCapability } from '../../src/shared/capability/kernel.js'
import { zodTools } from '../../src/zod/tools.js'

const reg = createRegistry()
reg.add(
  defineCapability({
    id: 'notes.read',
    summary: 'Read a note.',
    input: { name: 'string' },
    risk: 'read',
    run: async () => 1,
  }),
)
const files = [{ id: 'weekly-chase', what: 'chase', source: '// by hand — chase\nasync () => 1' }]
const [inspect] = zodTools(reg, {
  routines: () => ({ list: () => files, get: (id) => files.find((c) => c.id === id), run: async () => ({ ok: true }) }),
})
const run = async (args) => JSON.parse((await inspect.execute(args, {})).output[0].text)

describe('capability_inspect', () => {
  test('shows the object, a branch of it, and the source of a function', async () => {
    expect((await run({})).capabilities).toEqual(['notes'])
    expect(await run({ path: 'zod.capabilities.notes' })).toEqual({ type: 'object', keys: ['read'] })
    const fn = await run({ path: 'capabilities.notes.read', source: true })
    expect(fn.type).toBe('function')
    expect(fn.source).toContain('capability notes.read')
    expect(fn.source).toContain('async () => 1') // the code that runs, not the wrapper
    expect(fn.contract).toMatchObject({ id: 'notes.read', risk: 'read' })
  })

  test('a path that does not exist says what does', async () => {
    const r = await inspect.execute({ path: 'capabilities.nope' }, {})
    expect(r.isError).toBe(false) // information, so the agent sees it
    expect(JSON.parse(r.output[0].text)).toMatchObject({ exists: false, has: { capabilities: ['notes'] } })
  })

  test('saved routines appear under code.routines with their script as the source', async () => {
    expect((await run({})).code).toEqual(['routines'])
    expect(await run({ path: 'code.routines' })).toEqual({ type: 'object', keys: ['weekly_chase'] })
    expect((await run({ path: 'code.routines.weekly_chase', source: true })).source).toBe(files[0].source)
  })

  test('inside the app, instructions send extension to routine_save, never to in-process code', async () => {
    const { instructions } = await run({})
    expect(instructions).toContain('routine_save')
    expect(instructions).not.toContain('zod.extend')
  })
})
