// Phase 1 (budgets instead of 12 steps) and phase 2 (the decision model reads more arguments), each measured against the way it worked before:
// "before" is the same code run with the old limit (runSteps: 12) or with argument reading off (decisionExtract: false).
import { describe, expect, test } from 'bun:test'
import { budgetOf, DEFAULTS } from '../../src/client/runtime/browser-hub/budget.js'
import { createDecider } from '../../src/client/runtime/browser-hub/decide.js'
import { createBrowserHub } from '../../src/client/runtime/browser-hub/index.js'
import { createRequester } from '../../src/client/runtime/browser-hub/requester.js'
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
      if (text instanceof Response) return text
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
  return { start, rows, toolRuns, forced, bodies, decisions, hub, events }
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
    const calls = (w) => w.bodies.filter((b) => b.tools?.length > 0 && !b.tool_choice).length // requests with a tool list and no forced tool: the chat model's own step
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
    expect(alwaysDefer.rows().some((r) => r.includes('consulting the chat model'))).toBe(true)

    const now = world({}, { decide: split, chat: () => 'ok' })
    await now.start('how is zod?')
    expect(now.rows().some((r) => r.includes('looking again at zod_status, chat_manage, models_list'))).toBe(true)
    expect(now.toolRuns()).toBe(1)
    expect(calls(now)).toBe(0)
  })
})

// ---- the audit's three scenarios: a part the plan leaves out, a result a part needs, a chat model that is down
const planJson = (parts, checks) => JSON.stringify({ parts, checks })
/** A decision model for a planned job: the first look plans; each part runs one tool then finishes; the judgments are scripted per key. */
const planner = (judgments) => (b) => {
  if (!b.questions.next) {
    const keys = Object.keys(b.questions)
    if (keys.some((k) => /^[dcptra]\d/.test(k)))
      return Object.fromEntries(keys.map((k) => [k, { type: 'noul', noul: judgments(k, JSON.parse(b.state)) }]))
    return { part: { type: 'choice', choice: 'all', probabilities: { all: 1 } } }
  }
  const st = JSON.parse(b.state)
  if (String(st.objective).includes('Your part:')) return st.last ? finished : choose('zod_status')
  const done = (st.history || []).some((h) => /^part \d/.test(h.gist)) // the parts have finished: report
  return done ? finished : { ...calm, next: { type: 'choice', choice: 'plan', probabilities: { plan: 0.95 } } }
}
const asPlan = (parts, checks) => (b) =>
  String(b.messages?.[0]?.content).includes('Split the job') ? planJson(parts, checks) : 'ok'

describe('the audit: what the plan leaves out, what a part needs, a chat model that is down', () => {
  test('a thing the person asked for that no part covers becomes a part of its own', async () => {
    const parts = [
      { task: 'check status', after: [] },
      { task: 'list chats', after: [] },
    ]
    const checks = ['check status', 'list chats', 'make the skill weekly-review']
    const w = world({}, { decide: planner((k) => (k === 'c2' ? 0 : 1)), chat: asPlan(parts, checks) })
    await w.start('do these three things')
    const split = w.rows().find((r) => r.includes('Split into'))
    expect(split).toContain('Split into 3 parts (1 added: the plan had left them out)')
    expect(split).toContain('make the skill weekly-review')
    expect(w.rows().some((r) => r.startsWith('[Part 3]'))).toBe(true)
  })
  test('what the results do not show done becomes a new part in a recovery round, then the job is reported', async () => {
    const parts = [
      { task: 'check status', after: [] },
      { task: 'list chats', after: [] },
    ]
    const w = world(
      {},
      {
        decide: planner((k, state) => (state.results && k === 'c1' ? 0 : 1)),
        chat: asPlan(parts, ['check status', 'list chats']),
      },
    )
    await w.start('do both')
    expect(w.rows().some((r) => r.includes('Round 1: doing what is not shown done: list chats'))).toBe(true)
    expect(w.rows().some((r) => r.startsWith('[Part 3]'))).toBe(true)
  })
  test('the decision model builds the parts itself from what the job needs, and the chat model writes no plan', async () => {
    const base = planner((k) => (k.startsWith('d') ? 0 : 1))
    const w = world(
      {},
      {
        decide: (b) => {
          const keys = Object.keys(b.questions)
          if (keys.some((k) => /^n\d/.test(k)))
            return Object.fromEntries(
              keys.map((k) => [k, { type: 'noul', noul: k === 'n0' || k === 'n1' ? 0.9 : 0.1 }]),
            )
          return base(b)
        },
        chat: () => 'ok',
      },
    )
    await w.start('do several things')
    expect(w.rows().some((r) => r.includes('Built by the decision model from what the job needs: 2 parts'))).toBe(true)
    expect(w.rows().some((r) => r.includes('consulting the chat model to write them'))).toBe(false)
    expect(w.bodies.some((b) => JSON.stringify(b.messages).includes('Split the job into 2 to 6 parts'))).toBe(false)
  })
  test('planBy chat keeps the chat model as the planner', async () => {
    const parts = [
      { task: 'check status', after: [] },
      { task: 'list chats', after: [] },
    ]
    const w = world(
      { planBy: 'chat' },
      { decide: planner(() => 1), chat: asPlan(parts, ['check status', 'list chats']) },
    )
    await w.start('do both')
    expect(w.rows().some((r) => r.includes('Built by the decision model'))).toBe(false)
    expect(w.rows().some((r) => r.includes('Split into 2 parts'))).toBe(true)
  })
  test('recovery is bounded: rounds stop at the limit however long something stays unmet', async () => {
    const parts = [
      { task: 'check status', after: [] },
      { task: 'list chats', after: [] },
    ]
    const w = world(
      {},
      {
        decide: planner((k, state) => (state.results && k === 'c1' ? 0 : 1)),
        chat: asPlan(parts, ['check status', 'list chats']),
      },
    )
    await w.start('do both')
    expect(w.rows().filter((r) => r.includes(' doing what is not shown done')).length).toBeLessThanOrEqual(3)
  })
  test('the decision model says which ready parts go together, and the row says so', async () => {
    const parts = [
      { task: 'check status', after: [] },
      { task: 'list chats', after: [] },
    ]
    const w = world(
      {},
      {
        decide: planner((k) => (k.startsWith('t1') || k.startsWith('d') ? 0 : 1)),
        chat: asPlan(parts, ['check status', 'list chats']),
      },
    )
    await w.start('do both')
    expect(w.rows().some((r) => r.includes('Ready: 1, 2 · together: 1'))).toBe(true)
  })
  test('the decision model finds the dependency the plan did not declare, and the part sees the other result', async () => {
    const parts = [
      { task: 'check status', after: [] },
      { task: 'save a note about the status', after: [] },
    ]
    const w = world(
      {},
      { decide: planner((k) => (k === 'd1_0' ? 1 : 1)), chat: asPlan(parts, ['check status', 'save a note']) },
    )
    await w.start('check status then save a note about it')
    const second = w.decisions.find(
      (x) => x.questions.next && String(JSON.parse(x.state).objective).includes('Your part: save a note'),
    )
    expect(JSON.parse(second.state).objective).toContain('What the other parts found so far')
    expect(JSON.parse(second.state).objective).toContain('check status:')
  })
  test('a chat model that keeps failing is not waited on again, and a fallback model takes over', async () => {
    const calls = []
    const st = { signal: new AbortController().signal, text: '', times: [], settings: {} }
    const ok = () => new Response('data: [DONE]\n\n', { status: 200 })
    const req = (fail) =>
      createRequester({
        retryMs: 1,
        show: () => {},
        fetchImpl: async (_u, init) => {
          calls.push(JSON.parse(init.body).model)
          return fail(JSON.parse(init.body).model) ? new Response('busy', { status: 429 }) : ok()
        },
      })
    const lone = req(() => true)
    await expect(lone({ ...st }, { base: 'https://p', model: 'a', key: 'k' }, [], [])).rejects.toThrow(/HTTP 429/)
    const asked = calls.length
    await expect(lone({ ...st }, { base: 'https://p', model: 'a', key: 'k' }, [], [])).rejects.toThrow(
      /not answering right now/,
    )
    expect(calls.length).toBe(asked) // the second request did not even go out
    calls.length = 0
    const withSpare = req((m) => m === 'a')
    const got = await withSpare(
      { ...st, settings: { llmFallbackModel: 'b' } },
      { base: 'https://p', model: 'a', key: 'k' },
      [],
      [],
    )
    expect(got.res.ok).toBe(true)
    expect(calls.at(-1)).toBe('b')
  })
  test('with the chat model down, a note is drafted from the request instead of stalling the run', async () => {
    const w = world(
      {},
      {
        decide: (b, d) =>
          b.questions.next
            ? d.filter((x) => x.questions.next).length > 1
              ? finished
              : choose('memory_remember')
            : { name: { type: 'extract_text', value: 'tea' }, note: { type: 'extract_text', value: null } },
        chat: (b) => (b.tool_choice ? new Response('busy', { status: 429 }) : 'ok'),
      },
    )
    await w.start('remember that I like tea')
    expect(w.rows().some((r) => r.includes('Drafted note for memory_remember'))).toBe(true)
    expect(await w.hub.files.read('memory/tea.md')).toContain('remember that I like tea')
  })
})

describe('a model kept for the run, and a plan that worked kept for the same job', () => {
  const chunk = (model) =>
    `data: ${JSON.stringify({ model, choices: [{ delta: { content: 'ok' } }] })}\n\ndata: [DONE]\n\n`
  test('a router model that answered is asked again by its own name, and let go of when it fails', async () => {
    const asked = []
    const st = { signal: new AbortController().signal, text: '', times: [], settings: {}, start() {} }
    let failPin = false
    const request = createRequester({
      retryMs: 1,
      show: () => {},
      fetchImpl: async (_u, init) => {
        const model = JSON.parse(init.body).model
        asked.push(model)
        if (model === 'vendor/real:free' && failPin) return new Response('no', { status: 400 }) // no tools for it
        return new Response(chunk('vendor/real:free'), { status: 200 })
      },
    })
    const provider = { base: 'https://p', model: 'openrouter/free', key: 'k' }
    const tool = [{ type: 'function', function: { name: 'x', parameters: { type: 'object', properties: {} } } }]
    const { readTurn } = await import('../../src/client/runtime/browser-hub/stream.js')
    const first = await request(st, provider, [], tool)
    await readTurn(first.res, { onText: () => {}, onThink: () => {} })
    expect(asked).toEqual(['openrouter/free'])
    const second = await request(st, provider, [], tool)
    await readTurn(second.res, { onText: () => {}, onThink: () => {} })
    expect(asked.at(-1)).toBe('vendor/real:free') // kept for the rest of the run
    failPin = true
    const third = await request(st, provider, [], tool)
    await readTurn(third.res, { onText: () => {}, onThink: () => {} })
    expect(st.pinBook.model).toBe('vendor/real:free') // the router answered again with the same model, so it is pinned again
    expect(asked.slice(-2)).toEqual(['vendor/real:free', 'openrouter/free']) // the pin failed once and the router was used at once
  })
  test('a plan that worked is saved, and the same job next time skips the chat-model planning request', async () => {
    const parts = [
      { task: 'check status', after: [] },
      { task: 'list chats', after: [] },
    ]
    const checks = ['check status', 'list chats']
    const same = planner((k, state) => (k.startsWith('p') ? 1 : state.results ? 1 : 1))
    const planRequests = (w) =>
      w.bodies.filter((b) => String(b.messages?.[0]?.content).includes('Split the job')).length
    const w = world({}, { decide: same, chat: asPlan(parts, checks) })
    await w.start('check Zod and list my chats')
    expect(planRequests(w)).toBe(1)
    expect(await w.hub.files.list('plans')).toHaveLength(1)
    // a second run in the same hub (same files): the saved plan is found and used
    await w.hub.handle('POST', '/api/chat', '', JSON.stringify({ runId: 'b2', prompt: 'check Zod and list my chats' }))
    for (let i = 0; i < 600 && w.hub.runner.running().length; i++) await new Promise((r) => setTimeout(r, 10))
    expect(planRequests(w)).toBe(1) // no second plan was written
    expect(w.rows().some((r) => r.includes('Same job as before: using the plan that worked'))).toBe(true)
  })
})
