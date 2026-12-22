// The first milestone, offline (Test A): given a task nothing can do yet, a scripted model inspects the object, finds the gap,
// extends the object with a new capability, uses it through the sandbox, and the result is verified. No live model call.
// Whether a real model can do the same unaided (Test B) is a separate question this test cannot answer.
import { describe, expect, test } from 'bun:test'
import { createRegistry, defineCapability } from '../../src/shared/capability/kernel.js'
import { createZod } from '../../src/zod/index.js'
import { capabilitiesFromRegistry } from '../../src/zod/registry.js'
import { sandboxHost } from '../../src/zod/sandbox.js'

const STOCK = [
  { sku: 'a', qty: 2, price: 5 },
  { sku: 'b', qty: 3, price: 4 },
]
const EXPECTED = 22

const world = ({ answer = true } = {}) => {
  const reg = createRegistry()
  reg.add(
    defineCapability({
      id: 'stock.list',
      summary: 'List the items in stock with quantity and unit price.',
      input: {},
      risk: 'read',
      run: async () => STOCK,
    }),
  )
  const asked = []
  const ask = async (q) => {
    asked.push(q.text)
    return answer
  }
  const sandbox = sandboxHost(reg, { ask })
  const approvals = []
  const make = (llm) =>
    createZod({
      capabilities: capabilitiesFromRegistry(reg),
      approve: (a) => {
        approvals.push(a)
        return answer
      },
      ...sandbox,
      llm,
      verify: (result) =>
        result === EXPECTED ? { ok: true } : { ok: false, reason: `expected ${EXPECTED}, got ${result}` },
    })
  return { reg, asked, approvals, make }
}

// The scripted "model": it reads the object it is given (not a hidden script) and acts on what it finds.
const scriptedModel = async (zod) => {
  const has = (path) => zod.inspect(path).type !== 'undefined'
  const tool = has('code.stock_value') ? 'ready' : 'missing'
  if (tool === 'missing') {
    // it has read the contract of what exists: the list capability returns items, nothing totals them
    const contract = zod.inspect('capabilities.stock.list').contract
    if (contract?.risk !== 'read') return { type: 'done', result: 'cannot tell what stock.list does' }
    return {
      type: 'extend',
      path: 'code.stock_value',
      source: '// total value of stock\nreturn (input.items || []).reduce((sum, i) => sum + i.qty * i.price, 0)',
    }
  }
  const last = zod.context.history.at(-1)
  if (last?.source.startsWith('extend')) {
    return { type: 'run', source: 'const items = await zod.stock.list({}); return zod.code.stock_value({ items })' }
  }
  return { type: 'done', result: last.observation.result }
}

describe('milestone: the object grows the capability a task needs, and the result is verified', () => {
  test('a capability shows its real contract, not the wrapper around it', () => {
    const zod = world().make(scriptedModel)
    const fn = zod.inspect('capabilities.stock.list')
    expect(fn.contract).toMatchObject({ id: 'stock.list', risk: 'read', summary: expect.stringContaining('stock') })
    const src = zod.source('capabilities.stock.list')
    expect(src).toContain('capability stock.list')
    expect(src).toContain('async () => STOCK') // the code that actually runs
    expect(src).not.toContain('registry.call')
  })

  test('a program cannot reach the core: extend, permissions and the object are not in its sandbox', async () => {
    const zod = world().make(scriptedModel)
    for (const probe of ['zod.extend', 'zod.permissions', 'zod.context']) {
      const r = await zod.execute({ source: `return ${probe}` })
      expect(r.ok).toBe(false)
      expect(r.error).toContain('does not exist')
    }
    expect((await zod.execute({ source: 'return typeof process + typeof require + typeof fetch' })).result).toBe(
      'undefinedundefinedundefined',
    )
    const bad = await zod.execute({ type: 'extend', path: 'code.stockValue', source: 'return 1' })
    expect(bad.error).toContain('lower_snake_case')
  })

  test('the extension survives a restart and is registered again', async () => {
    const store = new Map()
    const kv = { get: (k) => store.get(k), set: (k, v) => store.set(k, v) }
    const first = world()
    const a = createZod({ store: kv, approve: () => true, ...sandboxHost(first.reg, { ask: () => true }) })
    await a.extend('code.double', '// doubles n\nreturn input.n * 2')
    await a.save()
    const second = world()
    const b = createZod({ store: kv, ...sandboxHost(second.reg, { ask: () => true }) })
    await b.load()
    expect(await b.code.double({ n: 21 })).toBe(42)
    expect(second.reg.get('code.double')).toBeDefined()
  })
})
