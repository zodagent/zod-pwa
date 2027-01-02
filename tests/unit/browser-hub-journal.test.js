import { expect, test } from 'bun:test'
import { createBrowserHub } from '../../src/client/runtime/browser-hub/index.js'
import { createFileStore, memoryAdapter } from '../../src/client/runtime/browser-hub/store.js'

const no = { type: 'noul', noul: 0 }
const yes = { type: 'noul', noul: 1 }
const calm = { done: no, more_to_do: yes, needs_person: no, can_continue: yes, stuck: no }

test('parallel steps lose no journal line', async () => {
  const files = createFileStore(memoryAdapter())
  let n = 0
  const tools = [
    { name: 'zod_status', description: 'status', inputSchema: { type: 'object', properties: {} } },
    {
      name: 'memory_recall',
      description: 'recall',
      inputSchema: { type: 'object', properties: { query: { type: 'string' } } },
    },
    {
      name: 'chats_search',
      description: 'search',
      inputSchema: { type: 'object', properties: { query: { type: 'string' } }, required: ['query'] },
    },
  ]
  const h2 = createBrowserHub({
    files,
    retryMs: 1,
    secrets: { daemon: JSON.stringify({ port: 8785, token: 'tok-tok-tok-tok-tok-tok-tok-tok' }) },
    // biome-ignore lint/complexity/noExcessiveCognitiveComplexity: test mock dispatch
    fetchImpl: async (url, init = {}) => {
      const u = String(url)
      const body = init.body ? JSON.parse(init.body) : {}
      if (u.includes('127.0.0.1:8785')) {
        const p = new URL(u).pathname
        if (p === '/mcp')
          return Response.json({
            jsonrpc: '2.0',
            id: 1,
            result: body.method === 'tools/list' ? { tools } : { content: [{ type: 'text', text: 'ok' }] },
          })
        if (p === '/api/browser/hello')
          return Response.json({ ok: true, app: 'zod-bridge', daemon: true, version: '0.6.0' })
        if (p === '/api/daemon/status')
          return Response.json({
            ok: true,
            version: '0.6.0',
            port: 8785,
            paused: false,
            extension: { connected: true, version: '1.17.0' },
          })
        if (p === '/api/daemon/connectors') return Response.json({ ok: true, servers: [], catalog: [] })
        return Response.json({ ok: true })
      }
      if (u.endsWith('/decisions')) {
        const req = JSON.parse(init.body)
        if (req.questions?.safe) return Response.json({})
        return Response.json({
          answers:
            ++n === 1
              ? {
                  ...calm,
                  next: {
                    type: 'choice',
                    choice: 'zod_status',
                    probabilities: { zod_status: 0.6, memory_recall: 0.35, chats_search: 0.34 },
                  },
                }
              : {
                  ...calm,
                  done: yes,
                  more_to_do: no,
                  next: { type: 'choice', choice: 'answer', probabilities: { answer: 1 } },
                },
        })
      }
      return new Response('data: {"choices":[{"delta":{"content":"ok"}}]}\n\ndata: [DONE]\n\n')
    },
  })
  await h2.handle(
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
      },
    }),
  )
  await h2.handle('POST', '/api/chat', '', JSON.stringify({ runId: 'j1', prompt: 'status of everything' }))
  for (let i = 0; i < 300 && h2.runner.running().length; i++) await new Promise((r) => setTimeout(r, 10))
  const lines = ((await files.read('journal/j1.md')) || '').split('\n').filter(Boolean)
  expect(lines.length).toBe(2) // zod_status and memory_recall ran together (chats_search needs an argument: not parallel)
})
