// Phase 1 (budgets instead of 12 steps) and phase 2 (the decision model reads more arguments), each measured against the way it worked before:
// "before" is the same code run with the old limit (runSteps: 12) or with argument reading off (decisionExtract: false).
import { describe, expect, test } from 'bun:test'
import { budgetOf, DEFAULTS } from '../../src/client/runtime/browser-hub/budget.js'
import { createDecider } from '../../src/client/runtime/browser-hub/decide.js'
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

describe('the budget', () => {
  test('defaults, settings inside their range, and what ran out', () => {
    let t = 0
    const b = budgetOf({}, () => t)
    expect(b.limits).toEqual(DEFAULTS)
    expect(b.over({ times: [] }, 0)).toBe('')
    expect(b.over({ times: [] }, DEFAULTS.steps)).toBe(`${DEFAULTS.steps} steps`)
    expect(b.over({ times: new Array(DEFAULTS.calls) }, 3)).toBe(`${DEFAULTS.calls} model calls`)
    t = DEFAULTS.seconds * 1000
    expect(b.over({ times: [] }, 3)).toBe(`${DEFAULTS.seconds} seconds`)
    expect(budgetOf({ runSeconds: 5, runSteps: 'x', runModelCalls: 90 }).limits).toEqual({
      seconds: DEFAULTS.seconds,
      steps: DEFAULTS.steps,
      calls: 90,
    })
  })
})

function world(settings = {}, { decide, chat }) {
  const bodies = []
  const decisions = []
  const hub = createBrowserHub({
    files: createFileStore(memoryAdapter()),
    retryMs: 1,
    fetchImpl: async (url, init = {}) => {
      const u = String(url)
      if (u.endsWith('/decisions')) {
        const b = JSON.parse(init.body)
        decisions.push(b)
        return Response.json({ answers: decide(b, decisions) })
      }
      if (u.endsWith('/models')) return Response.json({ data: [{ id: 'm', context_length: 32000 }] })
      const b = JSON.parse(init.body)
      bodies.push(b)
      const text = chat ? chat(b) : 'ok'
      return new Response(`data: ${JSON.stringify({ choices: [{ delta: { content: text } }] })}\n\ndata: [DONE]\n\n`, {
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
          ...settings,
        },
      }),
    )
    await hub.handle('POST', '/api/chat', '', JSON.stringify({ runId: 'b1', prompt }))
    for (let i = 0; i < 600 && hub.runner.running().length; i++) await new Promise((r) => setTimeout(r, 10))
  }
  const rows = () =>
    events.filter((e) => e.kind === 'tool_start' && e.run.name === 'decision').map((e) => e.run.args.decision)
  const toolRuns = () => events.filter((e) => e.kind === 'tool_start' && e.run.name !== 'decision').length
  const forced = () => bodies.filter((b) => b.tool_choice)
  return { start, rows, toolRuns, forced, bodies, decisions }
}

// a 15-step job: fifteen different looks at Zod, then done
const PARTS = ['all', 'app', 'model', 'daemon', 'extension', 'routines', 'connectors', 'agents', 'memory']
const fifteen = (b, decisions) => {
  if (!b.questions.next)
    return { part: { type: 'choice', choice: PARTS[(decisions.length - 1) % 9], probabilities: { x: 1 } } }
  const n = decisions.filter((d) => d.questions.next).length
  return n > 15 ? finished : choose('zod_status')
}

describe('phase 1: a long job finishes, a runaway one stops', () => {
  test('before: the old cap of 12 steps cuts a 15-step job off; now it completes', async () => {
    const before = world({ runSteps: 12 }, { decide: fifteen })
    await before.start('check everything about Zod, part by part')
    expect(before.toolRuns()).toBe(12)
    expect(before.rows().some((r) => r.includes('Stopped at the limit of 12 steps'))).toBe(true)

    const now = world({}, { decide: fifteen })
    await now.start('check everything about Zod, part by part')
    expect(now.toolRuns()).toBe(15)
    expect(now.rows().some((r) => r.includes('Stopped at the limit'))).toBe(false)
  })
  test('the model-call budget stops a run that keeps going, and says what is left', async () => {
    const w = world(
      { runModelCalls: 6 },
      { decide: (b, d) => (b.questions.next ? choose('zod_status') : fifteen(b, d)) },
    )
    await w.start('keep looking')
    expect(w.rows().some((r) => r.includes('Stopped at the limit of 6 model calls'))).toBe(true)
    expect(w.toolRuns()).toBeGreaterThan(0)
    expect(w.toolRuns()).toBeLessThanOrEqual(6)
    expect(w.bodies.at(-1).messages.at(-1).content).toContain('what is left')
  })
})

describe('phase 2: the decision model reads the arguments', () => {
  const listChats = (b) =>
    b.questions.next
      ? choose('chat_manage')
      : {
          op: { type: 'choice', choice: 'list', probabilities: { list: 0.9, new: 0.05 } },
          id: { type: 'extract_text', value: null },
          title: { type: 'extract_text', value: null },
          folder: { type: 'extract_text', value: null },
          task: { type: 'extract_text', value: null },
        }
  test('before: the chat model writes every argument; now it is not asked at all when the request says enough', async () => {
    const before = world(
      { decisionExtract: false },
      {
        decide: (b) => (b.questions.next ? choose('chat_manage') : finished),
        chat: (b) => (b.tool_choice ? '' : 'ok'),
      },
    )
    await before.start('list my chats')
    const now = world(
      {},
      {
        decide: (b, d) =>
          d.at(-1).questions.next
            ? d.filter((x) => x.questions.next).length > 1
              ? finished
              : choose('chat_manage')
            : listChats(b),
        chat: () => 'ok',
      },
    )
    await now.start('list my chats')
    expect(before.forced().length).toBeGreaterThanOrEqual(1)
    expect(now.forced().length).toBe(0)
    expect(now.toolRuns()).toBe(1)
  })
  test('it reads optional and chosen arguments, applies defaults, and names what is still missing', async () => {
    const tool = {
      type: 'function',
      function: {
        name: 'demo',
        description: 'demo',
        parameters: {
          type: 'object',
          properties: {
            op: { type: 'string', enum: ['list', 'rename'] },
            id: { type: 'string' },
            count: { type: 'number', default: 5 },
            flag: { type: 'boolean' },
            note: { type: 'string' },
            content: { type: 'string' },
          },
          required: ['op', 'id'],
        },
      },
    }
    const ask = (answers) =>
      createDecider({
        baseUrl: 'https://d.test/v1',
        model: 'd1',
        fetchImpl: async () =>
          Response.json({
            answers: { ...calm, next: { type: 'choice', choice: 'demo', probabilities: { demo: 0.9 } }, ...answers },
          }),
      }).decide({ objective: 'x', conversation: [], history: [], last: null, did: false, mode: 'ask' }, [tool])
    const full = await ask({
      op: { type: 'choice', choice: 'rename', probabilities: { rename: 0.9 } },
      id: { type: 'extract_text', value: 'abc' },
      count: { type: 'extract_number', value: null },
      flag: yes,
      note: { type: 'extract_text', value: null },
    })
    expect(full).toMatchObject({ op: 'call', args: { op: 'rename', id: 'abc', count: 5, flag: true }, missing: [] })
    expect(full.args.note).toBeUndefined() // the request did not say it
    expect(full.args.content).toBeUndefined() // free text is the chat model's
    const unsure = await ask({
      op: { type: 'choice', choice: 'list', probabilities: { list: 0.3, rename: 0.3 } },
      id: { type: 'extract_text', value: null },
    })
    expect(unsure.missing).toEqual(['op', 'id'])
    expect(unsure.args.op).toBeUndefined() // a choice it is not sure of is not taken
  })
  test('what is missing goes to the chat model once, with what is already set', async () => {
    const w = world(
      {},
      {
        decide: (b, d) =>
          b.questions.next
            ? d.filter((x) => x.questions.next).length > 1
              ? finished
              : choose('memory_remember')
            : { name: { type: 'extract_text', value: 'tea' }, note: { type: 'extract_text', value: null } },
        chat: () => 'ok',
      },
    )
    await w.start('remember that I like tea')
    expect(w.forced()).toHaveLength(1)
    expect(JSON.stringify(w.forced()[0].messages.at(-1))).toContain('already set')
    expect(JSON.stringify(w.forced()[0].messages.at(-1))).toContain('note')
  })
})

describe('phase 3: an unsure decision gets a second, narrower look before the chat model takes over', () => {
  // the first look splits its vote over many tools; asked again about only its three best, it is sure
  const split = (b, d) => {
    if (!b.questions.next) return { part: { type: 'choice', choice: 'app', probabilities: { app: 1 } } }
    const nexts = d.filter((x) => x.questions.next)
    const options = Object.keys(b.questions.next.criteria || {}).filter(
      (k) => !['answer', 'finish', 'ask', 'plan'].includes(k),
    )
    if (nexts.length > 2) return finished
    return options.length > 3
      ? {
          ...calm,
          next: {
            type: 'choice',
            choice: 'zod_status',
            probabilities: { zod_status: 0.3, chat_manage: 0.28, models_list: 0.2, answer: 0.1 },
          },
        }
      : {
          ...calm,
          next: {
            type: 'choice',
            choice: 'zod_status',
            probabilities: { zod_status: 0.8, chat_manage: 0.1, models_list: 0.05 },
          },
        }
  }
  test('before (one look): the chat model decides the step; now the decision model settles it with no tool loop', async () => {
    const calls = (w) => w.bodies.filter((b) => b.tools?.length > 3 && !b.tool_choice).length // the chat model's own tool-calling loop
    const alwaysDefer = world(
      {},
      {
        decide: (b, d) =>
          b.questions.next
            ? {
                ...calm,
                next: {
                  type: 'choice',
                  choice: 'zod_status',
                  probabilities: { zod_status: 0.3, chat_manage: 0.28, models_list: 0.2 },
                },
              }
            : split(b, d),
        chat: () => 'ok',
      },
    )
    await alwaysDefer.start('how is zod?')
    expect(calls(alwaysDefer)).toBeGreaterThanOrEqual(1)
    expect(alwaysDefer.rows().some((r) => r.includes('chat model decides this step'))).toBe(true)

    const now = world({}, { decide: split, chat: () => 'ok' })
    await now.start('how is zod?')
    expect(now.rows().some((r) => r.includes('looking again at zod_status, chat_manage, models_list'))).toBe(true)
    expect(now.toolRuns()).toBe(1)
    expect(calls(now)).toBe(0)
  })
})
