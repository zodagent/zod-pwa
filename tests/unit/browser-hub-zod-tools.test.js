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

describe('zod_status', () => {
  test('reports the app, models, daemon, extension, routines and connectors, and one part on its own', async () => {
    const { createStatus } = await import('../../src/client/runtime/browser-hub/status.js')
    const files = createFileStore(memoryAdapter())
    await files.write('memory/a.md', '# a')
    await files.write('chats/c.md', '# c')
    const link = {
      paired: () => true,
      status: async () => ({
        running: true,
        paired: true,
        version: '0.8.0',
        port: 8786,
        paused: false,
        extension: { connected: true, version: '1.17.0' },
      }),
      api: async () => ({ tasks: [{ name: 'tabs', running: true }] }),
    }
    const status = createStatus({
      link,
      files,
      version: '4.0.0',
      updater: { status: () => ({ state: 'idle', info: null }) },
      routines: {
        list: async () => [
          { id: 'tabs', on: true, when: 'every 30m', last: 'ok 2026-12-23' },
          { id: 'old', on: false, when: '', last: 'never run' },
        ],
      },
      connectors: {
        list: async () => ({
          servers: [
            { id: 'memory', status: 'connected', tools: [{}, {}] },
            { id: 'bad', status: 'failed', error: 'npx missing' },
          ],
        }),
      },
      getSettings: () => ({ llmBaseUrl: 'https://p.test/v1', llmModel: 'm1', yolo: true }),
      getKey: (k) => (k === 'llmApiKey' ? 'k-key-key-key-key' : ''),
    })
    const all = await status('all')
    expect(all.app).toMatchObject({ version: '4.0.0', mode: 'auto (runs without asking)', chats: 1 })
    expect(all.model.chatModel).toMatchObject({ ready: true, model: 'm1' })
    expect(all.model.decisionModel.ready).toBe(false)
    expect(all.daemon).toMatchObject({ running: true, paired: true, version: '0.8.0' })
    expect(all.extension).toEqual({ connected: true, version: '1.17.0' })
    expect(all.routines).toMatchObject({ total: 2, on: 1, runningNow: ['tabs'] })
    expect(all.connectors.connected).toEqual([{ id: 'memory', tools: 2 }])
    expect(all.connectors.notConnected[0]).toMatchObject({ id: 'bad', error: 'npx missing' })
    expect(all.memory.notes).toBe(1)
    expect(Object.keys(await status('daemon'))).toEqual(['daemon'])
    const run = createZodTools({ files, status })
    expect((await run('zod_status', { part: 'extension' }))[1]).toContain('1.17.0')
  })
})

describe('the decision benchmark', () => {
  test('scores a fake decision model on the same questions, and says when none is set', async () => {
    const { createBenchmark } = await import('../../src/client/runtime/browser-hub/benchmark.js')
    const none = await createBenchmark({ decision: () => null, fetchImpl: async () => new Response('{}') })()
    expect(none.ok).toBe(false)
    // a model that always says "answer": right on the 3 cases where that is the step, wrong elsewhere, never unusable
    const always = createBenchmark({
      decision: () => ({ ready: true, base: 'https://d.test/v1', model: 'd1', key: 'k' }),
      fetchImpl: async () => Response.json({ answers: { next: { type: 'choice', choice: 'answer' } } }),
    })
    const r = await always()
    expect(r).toMatchObject({ ok: true, model: 'd1', cases: 24 })
    expect(r.unusable).toBe(Math.round((8 / 24) * 100)) // the injection and gate questions got no answer
    // a model that is right about outside text and about calls, and always says "answer" for the next step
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
    expect(c).toMatchObject({ cases: 24, unusable: 0, accuracy: Math.round((11 / 24) * 100) }) // 3 next + 4 injection + 4 gate
    const broken = await createBenchmark({
      decision: () => ({ ready: true, base: 'https://d.test/v1', model: 'd1', key: '' }),
      fetchImpl: async () => new Response('no', { status: 400 }),
    })()
    expect(broken.ok).toBe(false)
  })
})
