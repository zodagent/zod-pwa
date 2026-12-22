import { afterAll, expect, test } from 'bun:test'
import { appendFileSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { validateDecision } from '../../../src/engine/contract.js'
import { openJournal } from '../../../src/engine/journal.js'
import { messagesFromJournal, runLoop } from '../../../src/engine/loop.js'
import { infer } from '../../../src/engine/model.js'
import { recover } from '../../../src/engine/recover.js'
import { buildStateView } from '../../../src/engine/state.js'

const dir = mkdtempSync(join(tmpdir(), 'zod-engine-'))
afterAll(() => rmSync(dir, { recursive: true, force: true }))
const text = (t, isError = false) => ({ output: [{ type: 'text', text: t }], isError })

test('the contract is closed: unknown verbs, unknown capabilities and approvals are refused', () => {
  expect(validateDecision({ op: 'approve' }).ok).toBe(false)
  expect(validateDecision({ op: 'act', capability: 'files_read', args: {} }, { capabilities: ['files_list'] }).ok).toBe(
    false,
  )
  const v = validateDecision(
    { op: 'act', capability: 'files_list', args: { path: 'x' } },
    { capabilities: ['files_list'] },
  )
  expect(v.ok && v.decision.calls[0]).toEqual({ id: '', capability: 'files_list', args: { path: 'x' } })
  expect(validateDecision({ op: 'finish', status: 'maybe' }).ok).toBe(false)
  expect(validateDecision({ op: 'ask', text: '' }).ok).toBe(false)
  expect(validateDecision({ op: 'finish', confidence: 2 }).ok).toBe(false)
})

test('the journal keeps every complete line and skips a torn one after a crash', () => {
  const j = openJournal(join(dir, 'j1'))
  j.append('r', { kind: 'open' })
  j.append('r', { kind: 'message', message: { role: 'user', content: 'hi' } })
  appendFileSync(j.file('r'), '{"seq":3,"kind":"mess') // power cut mid-write
  expect(j.read('r').map((e) => e.seq)).toEqual([1, 2])
  const j2 = openJournal(join(dir, 'j1')) // a new process
  expect(j2.append('r', { kind: 'final' }).seq).toBe(3)
  expect(j2.read('r').map((e) => e.kind)).toEqual(['open', 'message', 'final'])
  expect(j2.runs()).toEqual([{ run: 'r', ended: true, last: expect.objectContaining({ kind: 'final' }) }])
})

test('the state view stays small however long the run is', () => {
  const entries = Array.from({ length: 500 }, (_, i) => ({ seq: i, kind: 'result', ok: true, text: 'x'.repeat(5000) }))
  const view = buildStateView({ objective: 'y'.repeat(9000), entries })
  expect(JSON.stringify(view).length).toBeLessThan(4000)
  expect(view.history.length).toBe(8)
})

const scripted = (steps) => ({
  async decide() {
    const s = steps.shift()
    return s
  },
})
const toolMsg = (calls) => ({
  role: 'assistant',
  content: null,
  tool_calls: calls.map((c) => ({
    id: c.id,
    type: 'function',
    function: { name: c.name, arguments: JSON.stringify(c.args) },
  })),
})
const actStep = (calls) => ({
  decision: { op: 'act', calls: calls.map((c) => ({ id: c.id, capability: c.name, args: c.args })) },
  message: toolMsg(calls),
})
const finishStep = (say) => ({
  decision: { op: 'finish', status: 'done', say },
  message: { role: 'assistant', content: say },
  text: say,
})

function setup(name, steps, { gate = async () => undefined, tools } = {}) {
  const journal = openJournal(join(dir, name))
  const ran = []
  const map = new Map(
    Object.entries(
      tools || {
        files_list: { replay: 'safe', execute: async (a) => (ran.push(['files_list', a]), text('a b')) },
        files_write: { replay: 'unsafe', execute: async (a) => (ran.push(['files_write', a]), text('written')) },
      },
    ).map(([k, v]) => [k, { name: k, ...v }]),
  )
  const events = []
  const run = (extra = {}) =>
    runLoop({
      run: 'c1',
      journal,
      policy: scripted(steps),
      tools: map,
      offer: [],
      gate,
      events: {
        toolStart: (_id, n) => events.push(['start', n]),
        toolEnd: (_id, n, ok) => events.push(['end', n, ok]),
      },
      objective: 'do it',
      conversationId: 7,
      ...extra,
    })
  return { journal, ran, events, run }
}

test('a loop runs a tool, observes it, and finishes with the model answer', async () => {
  const t = setup('l1', [actStep([{ id: 'a', name: 'files_list', args: { path: '.' } }]), finishStep('done: a b')])
  const r = await t.run()
  expect(r.text).toBe('done: a b')
  expect(t.ran).toEqual([['files_list', { path: '.' }]])
  expect(t.events).toEqual([
    ['start', 'files_list'],
    ['end', 'files_list', true],
  ])
  expect(t.journal.read('c1').at(-1).kind).toBe('final')
  expect(messagesFromJournal(t.journal.read('c1')).map((m) => m.role)).toEqual(['assistant', 'tool', 'assistant'])
})

test('the gate stands between every decision and every action: a block means the tool never ran', async () => {
  const t = setup('l2', [actStep([{ id: 'w', name: 'files_write', args: { path: 'p' } }]), finishStep('not allowed')], {
    gate: async (call) => (call.name === 'files_write' ? { block: 'The person did not allow this.' } : undefined),
  })
  await t.run()
  expect(t.ran).toEqual([])
  expect(t.journal.read('c1').find((e) => e.kind === 'result')).toMatchObject({
    ok: false,
    text: 'The person did not allow this.',
  })
})

test('a decision naming a capability that is not there becomes an observation, not an action', async () => {
  const t = setup('l3', [actStep([{ id: 'x', name: 'rm_everything', args: {} }]), finishStep('ok')])
  const r = await t.run()
  expect(r.text).toBe('ok')
  expect(t.ran).toEqual([])
  expect(
    t.journal.read('c1').some((e) => e.kind === 'message' && /not an available capability/.test(e.message.content)),
  ).toBe(true)
})

test('the call budget blocks further calls without stopping the run', async () => {
  const t = setup('l4', [
    actStep([{ id: 'a', name: 'files_list', args: {} }]),
    actStep([{ id: 'b', name: 'files_list', args: {} }]),
    finishStep('stopped'),
  ])
  const r = await t.run({ maxCalls: 1 })
  expect(r.text).toBe('stopped')
  expect(t.ran.length).toBe(1)
})

test('after a restart an unsafe call that never finished is reported interrupted, never redone', async () => {
  const journal = openJournal(join(dir, 'r1'))
  journal.append('c', { kind: 'message', message: { role: 'user', content: 'go' } })
  journal.append('c', {
    kind: 'message',
    message: toolMsg([
      { id: 'w', name: 'files_write', args: {} },
      { id: 'l', name: 'files_list', args: {} },
    ]),
  })
  journal.append('c', { kind: 'act', callId: 'w', capability: 'files_write', args: {}, replay: 'unsafe' })
  journal.append('c', { kind: 'act', callId: 'l', capability: 'files_list', args: {}, replay: 'safe' })
  journal.append('done', { kind: 'final', status: 'done' })
  const r = recover(journal)
  expect(r).toEqual([
    {
      run: 'c',
      interrupted: [
        { callId: 'w', capability: 'files_write', redoable: false },
        { callId: 'l', capability: 'files_list', redoable: true },
      ],
    },
  ])
  const msgs = messagesFromJournal(journal.read('c'))
  expect(msgs.filter((m) => m.role === 'tool').map((m) => m.tool_call_id)).toEqual(['w', 'l'])
  expect(msgs.find((m) => m.tool_call_id === 'w').content).toMatch(/not repeated/)
})

test('the model client reads a streamed answer, tool calls and usage, and fixes a wrong finish reason', async () => {
  const sse = (...chunks) =>
    new Response(
      new ReadableStream({
        start(c) {
          for (const x of chunks)
            c.enqueue(new TextEncoder().encode(`data: ${typeof x === 'string' ? x : JSON.stringify(x)}\n\n`))
          c.close()
        },
      }),
      { headers: { 'content-type': 'text/event-stream' } },
    )
  const seen = []
  const r = await infer({
    baseUrl: 'http://x/v1',
    model: 'm',
    messages: [],
    onText: (d) => seen.push(d),
    fetchImpl: async () =>
      sse(
        { choices: [{ delta: { content: 'Hel' } }] },
        {
          choices: [
            {
              delta: {
                content: 'lo',
                tool_calls: [{ index: 0, id: 'c1', function: { name: 'files_list', arguments: '{"pa' } }],
              },
            },
          ],
        },
        {
          choices: [
            { delta: { tool_calls: [{ index: 0, function: { arguments: 'th":"."}' } }] }, finish_reason: 'stop' },
          ],
        },
        { choices: [], usage: { prompt_tokens: 10, completion_tokens: 3 } },
        '[DONE]',
      ),
  })
  expect(seen.join('')).toBe('Hello')
  expect(r.toolCalls).toEqual([{ id: 'c1', name: 'files_list', raw: '{"path":"."}', arguments: { path: '.' } }])
  expect(r.finish).toBe('tool_calls')
  expect(r.usage.input).toBe(10)
})

test('the model client retries a 503 and gives up on a 401', async () => {
  let n = 0
  const ok = () =>
    new Response('data: {"choices":[{"delta":{"content":"hi"},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n')
  const r = await infer({
    baseUrl: 'http://x',
    model: 'm',
    messages: [],
    baseDelayMs: 1,
    fetchImpl: async () => (++n < 2 ? new Response('busy', { status: 503 }) : ok()),
  })
  expect(r.text).toBe('hi')
  n = 0
  await expect(
    infer({
      baseUrl: 'http://x',
      model: 'm',
      messages: [],
      baseDelayMs: 1,
      fetchImpl: async () => (n++, new Response('no', { status: 401 })),
    }),
  ).rejects.toThrow(/401/)
  expect(n).toBe(1)
})

test('a call the model asked for that was never even started is answered as interrupted, so the transcript stays valid', () => {
  const journal = openJournal(join(dir, 'r2'))
  journal.append('c', { kind: 'message', message: { role: 'user', content: 'go' } })
  journal.append('c', { kind: 'message', message: toolMsg([{ id: 'x', name: 'files_write', args: {} }]) })
  recover(journal)
  const msgs = messagesFromJournal(journal.read('c'))
  expect(msgs.map((m) => m.role)).toEqual(['user', 'assistant', 'tool'])
  expect(msgs[2]).toMatchObject({ tool_call_id: 'x' })
  expect(msgs[2].content).toMatch(/not run/)
})

test('a Gemini thought signature goes back with its tool call, and a call from before gets the skip value', async () => {
  const sse2 = (...chunks) =>
    new Response(chunks.map((c) => `data: ${typeof c === 'string' ? c : JSON.stringify(c)}\n\n`).join(''))
  await infer({
    baseUrl: 'http://x',
    model: 'm',
    messages: [],
    fetchImpl: async () =>
      sse2(
        {
          choices: [
            {
              delta: {
                tool_calls: [
                  {
                    index: 0,
                    id: 'g1',
                    function: { name: 'f', arguments: '{}' },
                    extra_content: { google: { thought_signature: 'SIG' } },
                  },
                ],
              },
              finish_reason: 'tool_calls',
            },
          ],
        },
        '[DONE]',
      ),
  })
  let sent
  await infer({
    baseUrl: 'http://x',
    model: 'm',
    messages: [
      {
        role: 'assistant',
        content: null,
        tool_calls: [
          { id: 'g1', type: 'function', function: { name: 'f', arguments: '{}' } },
          { id: 'old', type: 'function', function: { name: 'f', arguments: '{}' } },
        ],
      },
    ],
    fetchImpl: async (_u, init) => (
      (sent = JSON.parse(init.body)), sse2({ choices: [{ delta: { content: 'ok' }, finish_reason: 'stop' }] }, '[DONE]')
    ),
  })
  expect(sent.messages[0].tool_calls.map((c) => c.extra_content.google.thought_signature)).toEqual([
    'SIG',
    'skip_thought_signature_validator',
  ])
})

test('the engine decides nothing about the window or loops: only a hard backstop stops a step repeated four times', async () => {
  const { t0 } = await import('../../../src/engine/policy/t0-rules.js')
  const state = { budget: { callsLeft: 100 }, context: { tokens: 99000, window: 100000 }, pending: {} }
  expect(t0(state, { entries: [] })).toBe(null) // a full window is the decision model's to notice
  const run = (n) => [
    { seq: 0, kind: 'message', message: { role: 'user', content: 'go' } },
    ...Array.from({ length: n }, (_, i) => [
      { seq: 1 + 2 * i, kind: 'act', callId: `c${i}`, capability: 'files_list', args: {} },
      { seq: 2 + 2 * i, kind: 'result', callId: `c${i}`, ok: true, text: 'x' },
    ]).flat(),
  ]
  expect(t0(state, { entries: run(3) })).toBe(null)
  expect(t0(state, { entries: run(4) })).toMatchObject({ op: 'generate', role: 'answer' })
})

test('a target is chosen among what another capability lists: read first, then one of exactly those', async () => {
  const closed = []
  const asked = []
  const tabs = JSON.stringify([
    { id: 11, title: 'YouTube', url: 'https://youtube.com/x' },
    { id: 12, title: 'Inbox - Gmail', url: 'https://mail.google.com/' },
  ])
  const journal = openJournal(join(dir, 'pick1'))
  const tools = new Map([
    ['browser_tabs', { name: 'browser_tabs', replay: 'safe', execute: async () => text(tabs) }],
    [
      'browser_close_tab',
      {
        name: 'browser_close_tab',
        replay: 'unsafe',
        execute: async (a) => {
          closed.push(a)
          return text('closed')
        },
      },
    ],
  ])
  let n = 0
  const policy = {
    // first it asks to close a tab, then it is done
    decide: async () =>
      n++ ? finishStep('closed it') : { decision: { op: 'construct', for: 'browser_close_tab', kind: 'args' } },
    choose: async (a) => {
      asked.push(a)
      return { key: '12', p: 0.9 }
    },
  }
  await runLoop({
    run: 'c1',
    journal,
    policy,
    tools,
    gate: async () => undefined,
    events: {},
    objective: 'close the gmail tab',
    conversationId: 7,
    picks: {
      browser_close_tab: {
        from: 'browser_tabs',
        param: 'tabId',
        numeric: true,
        candidates: (x) => JSON.parse(x).map((e) => ({ id: String(e.id), label: e.title })),
      },
    },
  })
  expect(asked[0].candidates).toEqual([
    { id: '11', label: 'YouTube' },
    { id: '12', label: 'Inbox - Gmail' },
  ])
  expect(closed).toEqual([{ tabId: 12 }])
  const acts = journal
    .read('c1')
    .filter((e) => e.kind === 'act')
    .map((e) => e.capability)
  expect(acts).toEqual(['browser_tabs', 'browser_close_tab']) // listed, then closed
})

test('when what a target is chosen from cannot be read, no target is invented: it is said and the next decision sees it', async () => {
  const closed = []
  const journal = openJournal(join(dir, 'pick2'))
  const tools = new Map([
    [
      'browser_tabs',
      { name: 'browser_tabs', replay: 'safe', execute: async () => text('the extension is not connected', true) },
    ],
    [
      'browser_close_tab',
      {
        name: 'browser_close_tab',
        replay: 'unsafe',
        execute: async (a) => {
          closed.push(a)
          return text('closed')
        },
      },
    ],
  ])
  let n = 0
  await runLoop({
    run: 'c1',
    journal,
    policy: {
      decide: async () =>
        n++
          ? finishStep('it is not connected')
          : { decision: { op: 'construct', for: 'browser_close_tab', kind: 'args' } },
      choose: async () => ({ key: '1', p: 1 }),
    },
    tools,
    gate: async () => undefined,
    events: {},
    objective: 'close the gmail tab',
    conversationId: 7,
    picks: { browser_close_tab: { from: 'browser_tabs', param: 'tabId', numeric: true, candidates: () => [] } },
  })
  expect(closed).toEqual([]) // never closed a tab it could not see
  expect(
    journal.read('c1').some((e) => e.kind === 'obs' && e.op === 'construct' && /nothing to choose among/.test(e.text)),
  ).toBe(true)
})
