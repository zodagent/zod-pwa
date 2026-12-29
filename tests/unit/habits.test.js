import { expect, test } from 'bun:test'
import {
  createHabits,
  distance,
  fingerprint,
  habitRow,
  sequenceOf,
  wordsOf,
} from '../../src/client/runtime/browser-hub/habits.js'
import { createBrowserHub } from '../../src/client/runtime/browser-hub/index.js'
import { createFileStore, memoryAdapter } from '../../src/client/runtime/browser-hub/store.js'

test('a request is its meaning words: fillers and short words do not count, and the same words are the same fingerprint', () => {
  expect(wordsOf('Please list my chats, then list chats!')).toEqual(['list', 'chats'])
  expect(fingerprint('list my chats')).toBe(fingerprint('Could you list chats please'))
  expect(fingerprint('')).toBe(0)
  expect(fingerprint('a of it')).toBe(0)
})

test('near requests are near and unlike requests are far, in bits', () => {
  const a = fingerprint('list my saved chats from this week')
  const b = fingerprint('list my saved chats from this month')
  const c = fingerprint('delete the old wallpaper files tomorrow morning')
  expect(distance(a, a)).toBe(0)
  expect(distance(a, b)).toBeLessThan(distance(a, c))
  expect(distance(a, c)).toBeGreaterThan(3)
  expect(distance(0, 0xffffffff)).toBe(32)
})

test('the sequence is the tool names of the history, and nothing else', () => {
  expect(
    sequenceOf([
      { gist: 'zod_status {} -> ok: fine' },
      { gist: 'part 1 "do it": done: x' },
      { gist: 'chat_manage {"op":"list"} -> failed: no' },
    ]),
  ).toEqual(['zod_status', 'chat_manage'])
})

test('the store keeps a habit, firms it up when the same sequence comes again, replaces it when another does, and finds it only when near', async () => {
  const files = createFileStore(memoryAdapter())
  const h = createHabits({ files })
  expect(await h.find('list my chats')).toBeNull()
  await h.learn('list my chats', ['chat_manage'])
  expect(await h.find('list chats')).toMatchObject({ dist: 0, n: 1, seq: ['chat_manage'] })
  await h.learn('list my chats', ['chat_manage'])
  expect((await h.find('list chats')).n).toBe(2)
  await h.learn('list my chats', ['zod_status', 'chat_manage'])
  expect(await h.find('list chats')).toMatchObject({ n: 1, seq: ['zod_status', 'chat_manage'] })
  expect(await h.find('delete the old wallpaper files tomorrow morning')).toBeNull()
  const kept = await files.read('habits/shadow.json')
  expect(kept).not.toContain('chats') // only a number and tool names are kept, never the words of the request
})

test('the note is numbers, and says whether the habit would have been right', () => {
  expect(habitRow(null, ['a'])).toEqual({ known: 0, dist: -1, seen: 0, plen: 0, alen: 1, pre: 0, match: 0 })
  const h = { dist: 1, n: 3, seq: ['a', 'b'] }
  expect(habitRow(h, ['a', 'b'])).toMatchObject({ known: 1, dist: 1, seen: 3, plen: 2, alen: 2, pre: 2, match: 1 })
  expect(habitRow(h, ['a', 'c', 'b'])).toMatchObject({ pre: 1, match: 0 })
  expect(habitRow(h, ['a'])).toMatchObject({ pre: 1, match: 0 }) // it would have done more than was needed
})

const calm = {
  done: { type: 'noul', noul: 0 },
  more_to_do: { type: 'noul', noul: 1 },
  needs_person: { type: 'noul', noul: 0 },
  can_continue: { type: 'noul', noul: 1 },
  stuck: { type: 'noul', noul: 0 },
}
const choose = (c) => ({ ...calm, next: { type: 'choice', choice: c, probabilities: { [c]: 0.95 } } })

test('through the hub: the second time the same request is made, the run notes a known habit that matched', async () => {
  const hub = createBrowserHub({
    files: createFileStore(memoryAdapter()),
    retryMs: 1,
    fetchImpl: async (url, init = {}) => {
      const u = String(url)
      if (u.endsWith('/decisions')) {
        const state = JSON.parse(JSON.parse(init.body).state || '{}')
        return Response.json({
          answers: choose(state.history?.some((h) => h.gist?.startsWith('zod_status')) ? 'answer' : 'zod_status'),
        })
      }
      if (u.endsWith('/models')) return Response.json({ data: [{ id: 'm', context_length: 32000 }] })
      const delta = JSON.parse(init.body).tool_choice
        ? { tool_calls: [{ index: 0, id: 'c1', function: { name: 'zod_status', arguments: '{}' } }] }
        : { content: 'all good' }
      return new Response(`data: ${JSON.stringify({ choices: [{ delta }] })}\n\ndata: [DONE]\n\n`, { status: 200 })
    },
  })
  await hub.handle(
    'POST',
    '/api/state',
    '',
    JSON.stringify({
      settings: {
        llmBaseUrl: 'https://p.test/v1',
        llmModel: 'm',
        llmApiKey: 'k-key-key-key-key',
        decisionModel: 'd1',
        decisionBaseUrl: 'https://d.test/v1',
        decisionApiKey: 'd-key-d-key-d-key',
        yolo: true,
      },
    }),
  )
  for (const id of ['one', 'two']) {
    await hub.handle('POST', '/api/chat', '', JSON.stringify({ runId: id, prompt: 'how is zod doing right now' }))
    for (let i = 0; i < 300 && hub.runner.running().length; i++) await new Promise((r) => setTimeout(r, 10))
    await new Promise((r) => setTimeout(r, 30)) // the habit note is written just after the run ends
  }
  const rows = JSON.parse((await hub.files.read('traces/rows.json')) || '[]').filter((r) => r.k === 'habit')
  expect(rows).toHaveLength(2)
  expect(rows[0]).toMatchObject({ known: 0, alen: 1 }) // the first time there was nothing to know
  expect(rows[1]).toMatchObject({ known: 1, dist: 0, seen: 1, plen: 1, alen: 1, pre: 1, match: 1 })
  for (const row of rows)
    for (const [k, v] of Object.entries(row)) expect(k === 'k' || typeof v === 'number').toBe(true)
  expect(JSON.stringify(rows)).not.toContain('zod doing')
})
