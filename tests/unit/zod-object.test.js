import { describe, expect, test } from 'bun:test'
import { localExec } from '../../src/zod/host.js'
import { createZod as bare } from '../../src/zod/index.js'

const createZod = (host = {}) => bare({ ...localExec(), ...host })

const memoryStore = () => {
  const m = new Map()
  return { get: (k) => m.get(k), set: (k, v) => m.set(k, v) }
}

describe('the ZOD object', () => {
  test('describes itself and shows real source', () => {
    const zod = createZod({ capabilities: { files: { read: (p) => p } } })
    expect(zod.help().capabilities).toEqual(['files'])
    expect(zod.inspect('capabilities.files')).toEqual({ type: 'object', keys: ['read'] })
    expect(zod.source('capabilities.files.read')).toContain('=>')
  })

  test('extension needs approval and only reaches code.* and state.*', async () => {
    let asked = 0
    const zod = createZod({
      approve: () => {
        asked++
        return true
      },
    })
    await zod.extend('code.inventory.balance', '(a, b) => a - b')
    expect(zod.code.inventory.balance(5, 2)).toBe(3)
    expect(zod.source('code.inventory.balance')).toBe('(a, b) => a - b')
    await expect(zod.extend('permissions.check', '() => true')).rejects.toThrow('only code.*, state.* and agents.*')
    expect(asked).toBe(1)
    const denied = createZod({ approve: () => false })
    await expect(denied.extend('code.x', '1')).rejects.toThrow('not approved')
  })

  test('the core cannot be replaced', () => {
    const zod = createZod()
    expect(() => {
      zod.extend = () => {}
    }).toThrow()
    expect(() => {
      zod.permissions.check = () => true
    }).toThrow()
  })

  test('state and extensions survive a restart; live capabilities come from the host', async () => {
    const store = memoryStore()
    const a = createZod({ store, approve: () => true })
    a.state.task = { id: 't1', progress: 4 }
    await a.extend('code.double', 'x => x * 2')
    await a.save()
    const b = createZod({ store, capabilities: { files: {} } })
    expect(await b.load()).toBe(true)
    expect(b.state.task.progress).toBe(4)
    expect(b.code.double(4)).toBe(8)
    expect(await createZod({ store: memoryStore() }).load()).toBe(false)
  })

  test('a host can refuse or sandbox extension source instead of running it in process', async () => {
    const ran = false
    const zod = createZod({
      approve: () => true,
      compile: () => {
        throw new Error('no in-process code')
      },
    })
    await expect(zod.extend('code.x', '(() => { globalThis.ran = true })()')).rejects.toThrow('no in-process code')
    expect(globalThis.ran).toBeUndefined()
    expect(ran).toBe(false)
  })

  test('an action that hangs or throws is an error result, and cancel stops it', async () => {
    const zod = createZod({ timeoutMs: 20 })
    expect(await zod.execute({ source: 'await new Promise(() => {})' })).toEqual({
      ok: false,
      error: 'timed out after 20ms',
    })
    const slow = createZod({})
    const mid = new AbortController()
    const p = slow.execute({ source: 'await new Promise(() => {})' }, { signal: mid.signal })
    mid.abort()
    expect(await p).toEqual({ ok: false, error: 'cancelled' })
  })

  test('a privileged host can replace how actions run', async () => {
    const zod = bare({ execute: async (source) => `sandboxed:${source}` })
    expect(await zod.execute({ source: 'x' })).toEqual({ ok: true, result: 'sandboxed:x' })
  })
})
