import { afterEach, describe, expect, test } from 'bun:test'
import { createRegistry, defineCapability } from '../../src/shared/capability/kernel.js'
import { createZod } from '../../src/zod/index.js'
import { zodPreamble } from '../../src/zod/prompt.js'
import { capabilitiesFromRegistry } from '../../src/zod/registry.js'

const cap = (id, risk = 'read') => defineCapability({ id, summary: `does ${id}`, input: {}, risk, run: async () => id })
const regOf = (...ids) => {
  const reg = createRegistry()
  for (const id of ids) reg.add(cap(id))
  return reg
}
const saved = process.env.ZOD_OBJECT_PROMPT
afterEach(() => {
  if (saved === undefined) delete process.env.ZOD_OBJECT_PROMPT
  else process.env.ZOD_OBJECT_PROMPT = saved
})

describe('the generated prompt block', () => {
  test('lists families with their call counts and a few actions, sorted, from the object', () => {
    const text = zodPreamble(regOf('shop.refund', 'shop.orders', 'mail.draft', 'a.b', 'a.c', 'a.d', 'a.e', 'a.f'))
    expect(text).toContain('capability_inspect')
    expect(text).toContain('- zod.shop: 2 calls, like refund, orders')
    expect(text).toContain('- zod.a: 5 calls, like b, c, d, e, …')
    expect(text.indexOf('zod.a:')).toBeLessThan(text.indexOf('zod.mail:'))
  })

  test('leaves out what a program cannot call, and says nothing when there is nothing', () => {
    const text = zodPreamble(regOf('routine.run', 'capability.find', 'routine.save', 'shop.orders'))
    expect(text).toContain('zod.shop')
    for (const f of ['zod.script', 'zod.capability', 'zod.routine']) expect(text).not.toContain(f)
    expect(zodPreamble(regOf('routine.run'))).toBe('')
  })

  test('it cannot drift: every family it names exists on the object, and every path it points at resolves', () => {
    const reg = regOf('shop.refund', 'shop.orders', 'mail.draft')
    const zod = createZod({ capabilities: capabilitiesFromRegistry(reg) })
    const named = [...zodPreamble(reg).matchAll(/^- zod\.(\w+):/gm)].map((m) => m[1])
    expect(named.sort()).toEqual(zod.help().capabilities.sort())
    for (const f of named) expect(zod.inspect(`capabilities.${f}`).type).toBe('object')
  })

  test('a long list is cut with a pointer to the rest', () => {
    const ids = Array.from({ length: 35 }, (_, i) => `fam${String(i).padStart(2, '0')}.go`)
    const text = zodPreamble(regOf(...ids))
    expect(text.match(/^- zod\./gm).length).toBe(30)
    expect(text).toContain('and 5 more families')
  })
})

describe('the prompt is unchanged unless the switch is on', () => {
  test('ZOD_OBJECT_PROMPT=1 adds the block to the agent instructions; otherwise the instructions are what they were', async () => {
    await import('../../src/server/agent/engine-host.js') // the agent's tools are registered when it loads
    const { PREAMBLE } = await import('../../src/server/agent/agent-parts.js')
    delete process.env.ZOD_OBJECT_PROMPT
    const off = PREAMBLE()
    expect(off).not.toContain('The zod object holds everything')
    process.env.ZOD_OBJECT_PROMPT = '1'
    const on = PREAMBLE()
    expect(on).toContain('The zod object holds everything')
    expect(on).not.toContain('Rules:')
    delete process.env.ZOD_OBJECT_PROMPT
    expect(PREAMBLE()).toBe(off)
  })
})

describe('the object stays small however big it grows', () => {
  const big = () => {
    const zod = createZod({})
    for (let f = 0; f < 40; f++) {
      zod.capabilities[`fam${f}`] = Object.fromEntries(Array.from({ length: 30 }, (_, i) => [`call${i}`, () => i]))
    }
    return zod
  }

  test('outline stops at the depth and names what it cut', () => {
    const text = big().outline('capabilities', { depth: 1, maxKeys: 5 })
    expect(text).toContain('capabilities: 40 keys')
    expect(text).toContain('+35 more')
    expect(text).not.toContain('call0')
    expect(big().outline('capabilities', { depth: 2, maxKeys: 3 })).toContain('call0')
  })

  test('outline never passes its character budget and says so', () => {
    const text = big().outline('capabilities', { depth: 3, maxKeys: 40, maxChars: 400 })
    expect(text.length).toBeLessThan(480)
    expect(text).toContain('cut')
  })

  test('a missing path is said, not thrown', () => {
    expect(big().outline('nothing.here')).toContain('does not exist')
  })

  test('the prompt block respects its budget at any depth', () => {
    const ids = Array.from({ length: 30 }, (_, f) => Array.from({ length: 20 }, (_, i) => `fam${f}.call${i}`)).flat()
    for (const depth of [1, 2]) expect(zodPreamble(regOf(...ids), { depth, maxChars: 1500 }).length).toBeLessThan(1700)
  })
})
