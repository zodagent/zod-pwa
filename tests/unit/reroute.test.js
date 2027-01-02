// A run that goes in circles takes a new route before it ends; a draft is shown, not kept in a note; a "yes" answers the last offer.
import { describe, expect, test } from 'bun:test'
import { createDecider } from '../../src/client/runtime/browser-hub/decide.js'
import { createBrowserHub } from '../../src/client/runtime/browser-hub/index.js'
import { chatPrompt, DECISION_GUIDE } from '../../src/client/runtime/browser-hub/prompts.js'
import { MAX_REROUTES, mayReroute, reroute } from '../../src/client/runtime/browser-hub/reroute.js'
import { createFileStore, memoryAdapter } from '../../src/client/runtime/browser-hub/store.js'

const no = { type: 'noul', noul: 0 }
const yes = { type: 'noul', noul: 1 }
const tool = (n) => ({
  type: 'function',
  function: { name: n, description: n, parameters: { type: 'object', properties: {} } },
})
const stuckAnswers = {
  done: no,
  more_to_do: yes,
  needs_person: no,
  can_continue: yes,
  stuck: { type: 'noul', noul: 0.95 },
  next: { type: 'choice', choice: 'zod_status', probabilities: { zod_status: 0.95 } },
}
const decider = (answers) =>
  createDecider({
    baseUrl: 'https://d.test/v1',
    model: 'd1',
    fetchImpl: async () => Response.json({ answers }),
  })
const base = { objective: 'x', conversation: [], history: [], last: { ok: false, text: 'x' }, did: true, mode: 'auto' }

describe('the stuck verdict', () => {
  test('ends the run as an answer marked stuck, so the harness can take a new route first', async () => {
    const r = await decider(stuckAnswers).decide(base, [tool('zod_status')])
    expect(r).toMatchObject({ op: 'answer', stuck: true })
    expect(r.brief).toContain('other routes were tried')
    expect(r.brief).not.toContain('route that is left')
  })
  test('the step right after a new route was ordered is not cut short by the same verdict', async () => {
    const r = await decider(stuckAnswers).decide({ ...base, rerouted: true }, [tool('zod_status')])
    expect(r).toMatchObject({ op: 'call', name: 'zod_status' })
  })
  test('only a stuck verdict can be rerouted, and only MAX_REROUTES times', () => {
    expect(mayReroute({}, { op: 'answer' })).toBe(false)
    expect(mayReroute({}, { op: 'answer', stuck: true })).toBe(true)
    expect(mayReroute({ reroutes: MAX_REROUTES }, { op: 'answer', stuck: true })).toBe(false)
  })
  test('a reroute tells the decision model through its history and marks where the history stood', () => {
    const rows = []
    const run = { st: {}, history: [{ gist: 'a' }] }
    expect(reroute(run, { why: 'stuck 95%', ms: 5 }, (...a) => rows.push(a))).toEqual({})
    expect(run.reroutes).toBe(1)
    expect(run.history.at(-1).gist).toContain('route not tried yet')
    expect(run.reroutedAt).toBe(run.history.length)
    expect(rows[0][1]).toContain('1 of 2')
  })
})

describe('the prompts', () => {
  test('a draft is shown and asked about, a yes does the offered thing, memory is not where this chat is kept', () => {
    const writer = chatPrompt({ harness: true, paired: true })
    expect(writer).toContain('put that exact text in your reply')
    expect(writer).toContain('never say you drafted something without showing it')
    expect(chatPrompt({ harness: false, paired: true })).toContain('show all of it in your reply')
    expect(DECISION_GUIDE).toContain('answers your own last offer')
    expect(DECISION_GUIDE).toContain('memory_recall is for what the person told you in earlier chats')
    expect(DECISION_GUIDE).toContain('frame from another site')
  })
})

function world(decide) {
  const decisions = []
  const bodies = []
  const tools = [
    { name: 'browser_tabs', description: 'tabs', inputSchema: { type: 'object', properties: {} } },
    { name: 'zod_status', description: 'status', inputSchema: { type: 'object', properties: {} } },
    {
      name: 'chat_manage',
      description: 'chat',
      inputSchema: { type: 'object', properties: { op: { type: 'string' } } },
    },
  ]
  const hub = createBrowserHub({
    files: createFileStore(memoryAdapter()),
    retryMs: 1,
    secrets: { daemon: JSON.stringify({ port: 8785, token: 'tok-tok-tok-tok-tok-tok-tok-tok' }) },
    // biome-ignore lint/complexity/noExcessiveCognitiveComplexity: test mock dispatch
    fetchImpl: async (url, init = {}) => {
      const u = String(url)
      const body = init.body ? JSON.parse(init.body) : {}
      if (u.includes('127.0.0.1:8785')) {
        const p = new URL(u).pathname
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
        if (p === '/mcp') {
          if (body.method === 'tools/list') return Response.json({ jsonrpc: '2.0', id: 1, result: { tools } })
          const name = body.params?.name
          const text = name === 'zod_status' ? '{"ok":true}' : 'ok'
          return Response.json({ jsonrpc: '2.0', id: 1, result: { content: [{ type: 'text', text }] } })
        }
        return Response.json({ ok: true })
      }
      if (u.endsWith('/decisions')) {
        const b = JSON.parse(init.body)
        decisions.push(b)
        return Response.json({ answers: decide(b, decisions) })
      }
      if (u.endsWith('/models')) return Response.json({ data: [{ id: 'm', context_length: 32000 }] })
      bodies.push(JSON.parse(init.body))
      return new Response(`data: ${JSON.stringify({ choices: [{ delta: { content: 'ok' } }] })}\n\ndata: [DONE]\n\n`, {
        status: 200,
      })
    },
  })
  const events = []
  hub.sockets.add({ deliver: (d) => events.push(JSON.parse(d).event) })
  const start = async (prompt) => {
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
    await hub.handle('POST', '/api/chat', '', JSON.stringify({ runId: 'r1', prompt }))
    for (let i = 0; i < 600 && hub.runner.running().length; i++) await new Promise((r) => setTimeout(r, 10))
  }
  const rows = () =>
    events.filter((e) => e.kind === 'tool_start' && e.run.name === 'decision').map((e) => e.run.args.decision)
  const toolRuns = () => events.filter((e) => e.kind === 'tool_start' && e.run.name !== 'decision').length
  return { start, rows, toolRuns, bodies, decisions }
}

describe('a run that goes in circles', () => {
  test('takes two new routes, then ends with what was tried (it does not report a route as left)', async () => {
    // after its first step the decision model always says "stuck"; before the fix the run ended there with a report
    const w = world((b) =>
      b.questions.next
        ? { ...stuckAnswers, stuck: JSON.parse(b.state).history.length ? stuckAnswers.stuck : no }
        : { part: { type: 'choice', choice: 'all', probabilities: { x: 1 } } },
    )
    await w.start('check how Zod stands')
    const rerouted = w.rows().filter((r) => r.includes('taking a route not tried yet'))
    expect(rerouted).toHaveLength(MAX_REROUTES)
    expect(w.toolRuns()).toBe(1 + MAX_REROUTES) // the first step, then one new route after each reroute
    const last = w.bodies.at(-1).messages.at(-1).content
    expect(last).toContain('other routes were tried')
  })
})
