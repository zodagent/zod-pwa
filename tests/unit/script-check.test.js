import { describe, expect, test } from 'bun:test'
import { missingCalls, missingText, withPreflight } from '../../src/server/capability/script-check.js'
import { createRegistry, defineCapability } from '../../src/shared/capability/kernel.js'

const reg = createRegistry()
for (const [id, summary] of [
  ['web.fetch', 'Read one page.'],
  ['web.fetch_many', 'Read many pages.'],
  ['web.search', 'Search the web.'],
  ['files.read', 'Read a file.'],
])
  reg.add(defineCapability({ id, summary, input: {}, risk: 'read', run: () => 1 }))

describe('looking before running', () => {
  test('a call that is not there is found with what the family has, all of them at once', () => {
    const code =
      'const a = await zod.web.fech({}); const b = await zod.web.search({}); return zod.filez.read({}) + zod.help()'
    const m = missingCalls(code, reg)
    expect(m.map((x) => x.ref)).toEqual(['zod.web.fech', 'zod.filez.read'])
    expect(m[0].nearest[0]).toBe('fetch')
    expect(m[1].nearest[0]).toBe('zod.files')
    const text = missingText(m)
    expect(text).toContain('zod.web has: fetch (Read one page)')
    expect(text).toContain('zod.filez.read does not exist (nearest: zod.files')
  })

  test("the object's own functions and a plan that is fine are left alone; an empty registry compares with nothing", () => {
    expect(missingCalls('return [zod.web.fetch, zod.mcp.shop.list, zod.routines.call, zod.state.x]', reg)).toEqual([])
    expect(missingCalls('zod.nope.x()', createRegistry())).toEqual([])
  })

  test('routine_run answers once and runs nothing when a call is missing', async () => {
    let ran = 0
    const tool = withPreflight(
      { name: 'routine_run', execute: async () => (ran++, { output: [{ type: 'text', text: '{"ok":true}' }] }) },
      reg,
    )
    const bad = await tool.execute({ code: 'zod.web.nothing({})' })
    expect(bad.isError).toBe(true)
    expect(JSON.parse(bad.output[0].text).error).toContain('zod.web has:')
    expect(ran).toBe(0)
    await tool.execute({ code: 'zod.web.fetch({})' })
    expect(ran).toBe(1)
  })
})
