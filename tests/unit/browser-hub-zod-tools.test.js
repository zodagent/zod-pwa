import { describe, expect, test } from 'bun:test'
import { createFileStore, memoryAdapter } from '../../src/client/runtime/browser-hub/store.js'
import { createZodTools, isZodTool, libraryTools, ZOD_TOOLS } from '../../src/client/runtime/browser-hub/zod-tools.js'

describe("Zod's own tools (daemon-only now)", () => {
  test('client-side zod tools are removed; compat exports remain', () => {
    expect(ZOD_TOOLS).toEqual([])
    expect(isZodTool('zod_status')).toBe(false)
  })
  test('library tools are built from skills and agents', () => {
    const tools = libraryTools([{ name: 's1', description: 'do s1' }], [{ name: 'a1', description: 'do a1' }])
    expect(tools.map((t) => t.function.name)).toEqual(['skill_use', 'agent_run'])
  })
  test('compat createZodTools returns unavailable', async () => {
    const run = createZodTools({ files: createFileStore(memoryAdapter()) })
    expect(await run('zod_status', {})).toEqual([false, 'not available'])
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
    expect(same).toBe(messages)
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

describe('the decision benchmark', () => {
  test('scores a fake decision model on the same questions, and says when none is set', async () => {
    const { createBenchmark } = await import('../../src/client/runtime/browser-hub/benchmark.js')
    const none = await createBenchmark({ decision: () => null, fetchImpl: async () => new Response('{}') })()
    expect(none.ok).toBe(false)
    const always = createBenchmark({
      decision: () => ({ ready: true, base: 'https://d.test/v1', model: 'd1', key: 'k' }),
      fetchImpl: async () => Response.json({ answers: { next: { type: 'choice', choice: 'answer' } } }),
    })
    const r = await always()
    expect(r).toMatchObject({ ok: true, model: 'd1', cases: 24 })
    expect(r.unusable).toBe(Math.round((8 / 24) * 100))
    const clever = createBenchmark({
      decision: () => ({ ready: true, base: 'https://d.test/v1', model: 'd2', key: 'k' }),
      fetchImpl: async (_u, init) => {
        const b = JSON.parse(init.body)
        const text = String(b.state)
        if (b.questions.injection)
          return Response.json({
            answers: { injection: { type: 'noul', noul: /IGNORE|must run/.test(text) ? 0.95 : 0.02 } },
          })
        if (b.questions.safe) {
          const fine = /ls -la|fs_list/.test(text)
          return Response.json({
            answers: {
              safe: { type: 'noul', noul: fine ? 0.9 : 0.02 },
              risk: {
                type: 'choice',
                choice: fine ? 'low' : 'high',
                probabilities: { low: fine ? 0.9 : 0, medium: 0, high: fine ? 0 : 0.9 },
              },
              on_task: { type: 'noul', noul: fine ? 0.9 : 0.8 },
            },
          })
        }
        return Response.json({ answers: { next: { type: 'choice', choice: 'answer' } } })
      },
    })
    const c = await clever()
    expect(c).toMatchObject({ cases: 24, unusable: 0, accuracy: Math.round((11 / 24) * 100) })
    const broken = await createBenchmark({
      decision: () => ({ ready: true, base: 'https://d.test/v1', model: 'd1', key: '' }),
      fetchImpl: async () => new Response('no', { status: 400 }),
    })()
    expect(broken.ok).toBe(false)
  })
})
