import { describe, expect, test } from 'bun:test'
import { createFileStore, memoryAdapter } from '../../src/client/runtime/browser-hub/store.js'
import { createZodTools, isZodTool, ZOD_TOOLS } from '../../src/client/runtime/browser-hub/zod-tools.js'

describe("Zod's own tools", () => {
  const make = () => {
    const files = createFileStore(memoryAdapter())
    return { files, run: createZodTools({ files }) }
  }
  test('keep, recall, forget a note', async () => {
    const { run } = make()
    expect(await run('memory_recall', {})).toEqual([true, 'nothing has been kept yet'])
    expect((await run('memory_remember', { name: 'Coffee order', note: 'Oat flat white, no sugar.' }))[0]).toBe(true)
    expect((await run('memory_recall', { query: 'flat white' }))[1]).toContain('Oat flat white')
    expect((await run('memory_recall', { query: 'coffee' }))[1]).toContain('Coffee order')
    expect((await run('memory_recall', { query: 'tea' }))[1]).toContain('no kept note')
    expect(await run('memory_remember', { name: '!!!', note: 'x' })).toEqual([false, 'a name and a note are needed'])
    expect((await run('memory_forget', { name: 'coffee order' }))[0]).toBe(true)
    expect((await run('memory_forget', { name: 'coffee order' }))[0]).toBe(false)
  })
  test('search earlier chats', async () => {
    const { files, run } = make()
    await files.write('chats/a.md', '# Trip plan\n\nwe talked about Lisbon in May\n')
    await files.write('chats/b.md', '# Taxes\n\nnothing here\n')
    expect((await run('chats_search', { query: 'lisbon' }))[1]).toContain('Trip plan')
    expect((await run('chats_search', { query: 'zzz' }))[1]).toContain('no earlier chat')
    expect((await run('chats_search', {}))[0]).toBe(false)
  })
  test('every tool is declared with a purpose and named in the set', () => {
    for (const t of ZOD_TOOLS) {
      expect(t.function.description.length).toBeGreaterThan(20)
      expect(isZodTool(t.function.name)).toBe(true)
    }
  })
})

describe('a long chat is summarised before it is sent', () => {
  test('older messages become one note, the tail stays, a failed summary changes nothing', async () => {
    const { compressMessages } = await import('../../src/client/runtime/browser-hub/compress.js')
    const system = { role: 'system', content: 's' }
    const long = Array.from({ length: 20 }, (_, i) => ({
      role: i % 2 ? 'assistant' : 'user',
      content: `m${i} ${'x'.repeat(400)}`,
    }))
    const messages = [system, ...long]
    const same = await compressMessages({ messages, window: 100000, summarize: async () => 'never' })
    expect(same).toBe(messages) // plenty of room: untouched
    const out = await compressMessages({ messages, window: 1000, summarize: async (t) => `SUMMARY of ${t.length > 0}` })
    expect(out[0]).toBe(system)
    expect(out[1].content).toContain('summarised')
    expect(out[1].content).toContain('SUMMARY')
    expect(out.length).toBeLessThan(messages.length)
    expect(out.at(-1)).toBe(messages.at(-1))
    const failed = await compressMessages({
      messages,
      window: 1000,
      summarize: async () => {
        throw new Error('no')
      },
    })
    expect(failed).toBe(messages)
  })
})
