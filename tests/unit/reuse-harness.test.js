// The active reuse path through the real harness, with a mock decision model and a mock chat model (no live calls): with both switches off nothing changes; with both on, a repeated
// looking-only tool call is answered from the earlier result, the decision model is asked yes/no, and a "no" runs the tool again.
import { expect, test } from 'bun:test'
import { createBrowserHub } from '../../src/client/runtime/browser-hub/index.js'
import { createFileStore, memoryAdapter } from '../../src/client/runtime/browser-hub/store.js'

const no = { type: 'noul', noul: 0 }
const yes = { type: 'noul', noul: 1 }
const calm = { done: no, more_to_do: yes, needs_person: no, can_continue: yes, stuck: no }
const choose = (choice) => ({ ...calm, next: { type: 'choice', choice, probabilities: { [choice]: 0.95 } } })
const finished = {
  ...calm,
  done: yes,
  more_to_do: no,
  next: { type: 'choice', choice: 'answer', probabilities: { answer: 0.95 } },
}

/** The mock decision model: reuse questions get the scripted answer; argument extraction is unsure of chat_manage's op; the next-step question alternates the two tools, then finishes. */
function answer(b, ctx) {
  if (b.questions.reuse) {
    ctx.asked.push(b)
    return { reuse: { type: 'noul', noul: ctx.reuseAnswer } }
  }
  if (!b.questions.next)
    return b.questions.op ? { op: { type: 'choice', choice: 'list', probabilities: { list: 0.1 } } } : {}
  ctx.nexts++
  return ctx.nexts > ctx.looks ? finished : choose(ctx.nexts % 2 ? 'zod_status' : ctx.tool)
}

async function run(settings, reuseAnswer, looks = 14, tool = 'models_list') {
  const asked = []
  const drafts = []
  const ctx = { nexts: 0, looks, tool, reuseAnswer, asked }
  const files = createFileStore(memoryAdapter())
  const hub = createBrowserHub({
    files,
    retryMs: 1,
    fetchImpl: async (url, init = {}) => {
      const u = String(url)
      if (u.endsWith('/decisions')) return Response.json({ answers: answer(JSON.parse(init.body), ctx) })
      if (u.endsWith('/models')) return Response.json({ data: [{ id: 'm', context_length: 32000 }] })
      return new Response(`data: ${JSON.stringify({ choices: [{ delta: { content: 'ok' } }] })}\n\ndata: [DONE]\n\n`, {
        status: 200,
      })
    },
  })
  const events = []
  hub.sockets.add({ deliver: (d) => events.push(JSON.parse(d).event) })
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
        ...settings,
      },
    }),
  )
  await hub.handle('POST', '/api/chat', '', JSON.stringify({ runId: 'r1', prompt: 'check Zod again and again' }))
  for (let i = 0; i < 600 && hub.runner.running().length; i++) await new Promise((r) => setTimeout(r, 10))
  const traceRows = JSON.parse((await files.read('traces/rows.json')) || '[]')
  const rows = events
    .filter((e) => e.kind === 'tool_start' && e.run.name === 'decision')
    .map((e) => e.run.args.decision)
  return {
    drafts: drafts.length,
    asked,
    traceRows,
    rows,
    toolRuns: events.filter((e) => e.kind === 'tool_start' && e.run.name !== 'decision').length,
  }
}

test('off by default: every repeated call runs, and the decision model is never asked about reuse', async () => {
  const off = await run({}, 1)
  expect(off.toolRuns).toBe(14)
  expect(off.asked.length).toBe(0)
  expect(off.rows.some((r) => r.startsWith('Reused'))).toBe(false)
  const onlyOne = await run({ modelInCharge: true }, 1) // reuse needs its own switch: asking never happens
  expect(onlyOne.asked.length).toBe(0)
  expect(onlyOne.rows.some((r) => r.startsWith('Reused'))).toBe(false)
})

test('both switches on, through the real harness: the network reuses repeats on its own and each reuse replaces exactly one tool run', async () => {
  const base = await run({ modelInCharge: true }, 1)
  const on = await run({ modelInCharge: true, modelCanReuse: true }, 1)
  const reused = (r) => r.rows.filter((x) => x.startsWith('Reused')).length
  expect(reused(on)).toBeGreaterThan(0)
  expect(on.toolRuns + reused(on)).toBe(base.toolRuns)
  // the shipped (round 3) network answers "reuse" itself in this state and never "ask", so the decision model is not consulted here (the ask branch is tested in reuse.test.js)
  expect(on.asked.length).toBe(0)
})

test('with the arguments not read confidently by the decision model: the same, and fewer chat-model requests to draft arguments', async () => {
  const base = await run({ modelInCharge: true }, 1, 10, 'chat_manage')
  const on = await run({ modelInCharge: true, modelCanReuse: true }, 1, 10, 'chat_manage')
  const reused = (r) => r.rows.filter((x) => x.startsWith('Reused')).length
  const drafted = (r) => r.rows.filter((x) => x.includes('Consulting the chat model for the arguments')).length
  expect(reused(on)).toBeGreaterThan(0)
  expect(on.toolRuns + reused(on)).toBe(base.toolRuns)
  expect(drafted(base)).toBeGreaterThan(0)
  expect(drafted(on)).toBeLessThan(drafted(base))
})

test('decision records v2 are written through the real harness, numbers only', async () => {
  const r = await run({}, 1, 4)
  const cycles = r.traceRows.filter((x) => x.k === 'cycle')
  expect(cycles.length).toBeGreaterThan(2)
  const calls = cycles.filter((x) => x.rec === 2 && x.op === 0)
  expect(calls.length).toBeGreaterThan(1)
  expect(calls.every((x) => x.pTop === 0.95 && x.det === 1 && typeof x.tid === 'number')).toBe(true)
  expect(calls.at(-1).calls).toBeGreaterThan(0) // the state store followed the run
  expect(JSON.stringify(r.traceRows)).not.toMatch(/zod_status|models_list|check Zod/) // no names, no words
})
