import { describe, expect, test } from 'bun:test'
import { createRegistry, defineCapability } from '../../src/shared/capability/kernel.js'
import { localExec } from '../../src/zod/host.js'
import { createZod } from '../../src/zod/index.js'
import { capabilitiesFromRegistry } from '../../src/zod/registry.js'

const registryWith = () => {
  const reg = createRegistry()
  reg.add(
    defineCapability({
      id: 'notes.read',
      summary: 'Read a note.',
      input: { name: 'string' },
      risk: 'read',
      run: async (a) => ({ text: `note ${a.name}` }),
    }),
  )
  return reg
}

describe('the capability registry as the ZOD object', () => {
  test('every capability becomes zod.capabilities.<family>.<action> and runs through the kernel', async () => {
    const reg = registryWith()
    const effects = []
    reg.onEffect((e) => effects.push(e))
    const zod = createZod({ capabilities: capabilitiesFromRegistry(reg) })
    expect(zod.help().capabilities).toEqual(['notes'])
    expect(zod.inspect('capabilities.notes')).toEqual({ type: 'object', keys: ['read'] })
    expect(zod.capabilities.notes.read.doc).toContain('Read a note.')
    expect(await zod.capabilities.notes.read({ name: 'a' })).toEqual({ text: 'note a' })
    expect(effects.length).toBeGreaterThan(0) // the kernel still records what happened
  })

  test('the kernel still refuses bad input, and a script run through execute cannot skip it', async () => {
    const zod = createZod({ ...localExec(), capabilities: capabilitiesFromRegistry(registryWith()) })
    const r = await zod.execute({ source: 'return zod.capabilities.notes.read({ name: 5 })' })
    expect(r.ok).toBe(false)
  })

  test('a capability that was a tool reads as a plain value, and its failure as an error', async () => {
    const reg = createRegistry()
    const asTool = (id, output, isError = false) =>
      reg.add(
        defineCapability({
          id,
          summary: id,
          input: {},
          risk: 'read',
          run: () => ({ output: [{ type: 'text', text: output }], isError }),
        }),
      )
    asTool('old.rows', '[{"a":1}]')
    asTool('old.words', 'just words')
    asTool('old.fails', '{"error":"no such thing"}', true)
    const zod = createZod({ capabilities: capabilitiesFromRegistry(reg) })
    expect(await zod.capabilities.old.rows()).toEqual([{ a: 1 }])
    expect(await zod.capabilities.old.words()).toBe('just words')
    await expect(zod.capabilities.old.fails()).rejects.toThrow()
  })
})
