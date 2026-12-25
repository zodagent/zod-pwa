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

test('both switches on, through the real harness: nothing changes when the arguments are already known (the network runs the call), and each reuse would replace exactly one tool run', async () => {
  const base = await run({ modelInCharge: true }, 1) // the same run with the small model in charge but reuse off
  const yesRun = await run({ modelInCharge: true, modelCanReuse: true }, 1)
  const noRun = await run({ modelInCharge: true, modelCanReuse: true }, 0)
  const reused = (r) => r.rows.filter((x) => x.startsWith('Reused')).length
  expect(yesRun.toolRuns + reused(yesRun)).toBe(base.toolRuns)
  expect(noRun.toolRuns + reused(noRun)).toBe(base.toolRuns)
  expect(reused(noRun)).toBeLessThanOrEqual(reused(yesRun)) // a "no" can only remove reuses that depended on asking
  // with the real weights, a repeat whose arguments the decision model already read gets "run again" (no chat-model draft to skip), so nothing is reused or asked here
  expect(reused(yesRun) + yesRun.asked.length).toBe(0)
  console.log(
    'reuse harness:',
    JSON.stringify({
      base: base.toolRuns,
      yes: { runs: yesRun.toolRuns, reused: reused(yesRun), asked: yesRun.asked.length },
      no: { runs: noRun.toolRuns, reused: reused(noRun), asked: noRun.asked.length },
    }),
  )
})

test('arguments the decision model cannot read: the network asks, a yes reuses the earlier result with no chat-model draft, a no runs the tool', async () => {
  const base = await run({ modelInCharge: true }, 1, 10, 'chat_manage')
  const yes = await run({ modelInCharge: true, modelCanReuse: true }, 1, 10, 'chat_manage')
  const no = await run({ modelInCharge: true, modelCanReuse: true }, 0, 10, 'chat_manage')
  const reused = (r) => r.rows.filter((x) => x.startsWith('Reused')).length
  console.log(
    'E2E',
    JSON.stringify({
      base: base.toolRuns,
      yes: [yes.toolRuns, reused(yes), yes.asked.length, yes.drafts],
      no: [no.toolRuns, reused(no), no.asked.length, no.drafts],
      baseDrafts: base.drafts,
    }),
  )
  expect(yes.asked.length).toBeGreaterThan(0)
  expect(reused(yes)).toBeGreaterThan(0)
  expect(yes.toolRuns + reused(yes)).toBe(base.toolRuns)
  const drafted = (r) => r.rows.filter((x) => x.includes('Consulting the chat model for the arguments')).length
  expect(drafted(yes)).toBeLessThan(drafted(base)) // fewer chat-model requests to draft arguments
  expect(drafted(base)).toBeGreaterThan(0)
  expect(reused(no)).toBe(0)
  expect(no.toolRuns).toBe(base.toolRuns)
})
