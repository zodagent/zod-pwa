import { expect, test } from 'bun:test'
import { createBrowserHub } from '../../src/client/runtime/browser-hub/index.js'
import { coverageOf, episodesOf, finish, turn } from '../../src/client/runtime/browser-hub/outcomes.js'
import { createStateStore } from '../../src/client/runtime/browser-hub/state-store.js'
import { createFileStore, memoryAdapter } from '../../src/client/runtime/browser-hub/store.js'

const fake = (extra = {}) => ({
  history: [],
  before: 0,
  last: null,
  depth: 0,
  st: { runId: 'chat-1', label: '', times: [{ kind: 'decision', ms: 5 }] },
  budget: { over: () => '' },
  state: createStateStore(),
  ...extra,
})
const numbers = (row) => Object.entries(row).every(([, v]) => typeof v === 'number' && Number.isFinite(v))

test('turn: the first cycle has no outcome; the next says what came of the decision before it', () => {
  const r = fake()
  expect(turn(r, 0, 0, 0, 1000)).toBeNull()
  r.history.push({ gist: 'fs_read {"path":"a"} -> ok: hello' })
  r.state.sync(r.history)
  r.last = { ok: true, text: 'hello', outside: false }
  const o = turn(r, 1, 1, 0, 1400)
  expect(o).toMatchObject({ step: 0, op: 0, ctl: 0, ran: 1, ok: 1, len: 5, chg: -1, dt: 400, nxt: 1 })
  expect(numbers(o)).toBe(true)
})

test('a decision that ran nothing says so, and a failed step says it failed', () => {
  const r = fake()
  turn(r, 0, 3, 0, 0) // plan
  expect(turn(r, 1, 0, 2, 10)).toMatchObject({ ran: 0, ok: -1, chg: -2, nxt: 0 })
  r.history.push({ gist: 'fs_read {} -> failed: nope' })
  r.state.sync(r.history)
  r.last = { ok: false, text: 'nope', outside: false }
  expect(turn(r, 2, 4, 0, 20)).toMatchObject({ step: 1, ctl: 2, ran: 1, ok: 0 })
})

test('finish: the last decision gets its outcome (nothing came next) and the run gets one row', () => {
  const r = fake()
  turn(r, 0, 0, 0, 0)
  turn(r, 1, 0, 3, 100)
  r.history.push({ gist: 'zod_status -> failed: x' })
  r.history.push({ gist: 'zod_status -> ok: y' })
  const [[k1, o], [k2, run]] = finish(r, 2500)
  expect([k1, k2]).toEqual(['outcome', 'run'])
  expect(o).toMatchObject({ nxt: -1, step: 1, ctl: 3, ran: 2 })
  expect(run).toMatchObject({
    dep: 0,
    steps: 2,
    secs: 2.5,
    model: 1,
    calls: 2,
    fails: 1,
    ctls: 1,
    lastOp: 0,
    budget: 0,
  })
  expect(numbers(o) && numbers(run)).toBe(true)
  expect(o.rn).toBe(run.rn)
  expect(finish(r, 3000)).toHaveLength(1) // a second finish has no decision left to settle
})

test('a run that ran out of budget says so', () => {
  const r = fake({ budget: { over: () => '40 steps' } })
  turn(r, 0, 0, 0, 0)
  expect(finish(r, 10).at(-1)[1].budget).toBe(1)
})

test('episodesOf joins cycles, outcomes and the run, and keeps two turns of one chat apart', () => {
  const key = (rs) => ({ rn: 7, rl: 0, rs })
  const rows = [
    { k: 'cycle', step: 1, ...key(100) },
    { k: 'cycle', step: 0, ...key(100) },
    { k: 'outcome', step: 0, ok: 1, ...key(100) },
    { k: 'run', steps: 2, ...key(100) },
    { k: 'cycle', step: 0, ...key(200) },
    { k: 'cycle', step: 0, op: 1 }, // an old note with no run key: skipped
  ]
  const eps = episodesOf(rows)
  expect(eps).toHaveLength(2)
  const a = eps.find((e) => e.key === '7:0:100')
  expect(a.steps.map((s) => s.cycle.step)).toEqual([0, 1])
  expect(a.steps[0].outcome.ok).toBe(1)
  expect(a.steps[1].outcome).toBeNull()
  expect(a.run.steps).toBe(2)
  expect(eps.find((e) => e.key === '7:0:200').run).toBeNull()
})

const calm = {
  done: { type: 'noul', noul: 0 },
  more_to_do: { type: 'noul', noul: 1 },
  needs_person: { type: 'noul', noul: 0 },
  can_continue: { type: 'noul', noul: 1 },
  stuck: { type: 'noul', noul: 0 },
}
const choose = (c) => ({ ...calm, next: { type: 'choice', choice: c, probabilities: { [c]: 0.95 } } })

/** A whole turn through the hub: the decision model picks zod_status, then answers; the chat model writes the arguments, then the words. */
async function turnThroughHub(settings = {}) {
  let n = 0
  const hub = createBrowserHub({
    files: createFileStore(memoryAdapter()),
    retryMs: 1,
    fetchImpl: async (url, init = {}) => {
      const u = String(url)
      if (u.endsWith('/decisions')) return Response.json({ answers: choose(++n === 1 ? 'zod_status' : 'answer') })
      if (u.endsWith('/models')) return Response.json({ data: [{ id: 'm', context_length: 32000 }] })
      const forced = JSON.parse(init.body).tool_choice
      const delta = forced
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
        ...settings,
      },
    }),
  )
  await hub.handle(
    'POST',
    '/api/chat',
    '',
    JSON.stringify({ runId: 'secret-chat-name', prompt: 'my password is hunter2' }),
  )
  for (let i = 0; i < 300 && hub.runner.running().length; i++) await new Promise((r) => setTimeout(r, 10))
  return hub
}

test('through the hub: a turn leaves cycle, outcome and run notes that join into one episode, with no words in them', async () => {
  const hub = await turnThroughHub()
  const rows = JSON.parse((await hub.files.read('traces/rows.json')) || '[]')
  const kinds = rows.map((r) => r.k)
  expect(kinds.filter((k) => k === 'cycle')).toHaveLength(2)
  expect(kinds.filter((k) => k === 'outcome')).toHaveLength(2)
  expect(kinds.filter((k) => k === 'run')).toHaveLength(1)
  expect(kinds.filter((k) => k === 'gate')).toHaveLength(1) // the one tool call passed the gate
  for (const row of rows)
    for (const [k, v] of Object.entries(row)) expect(k === 'k' || typeof v === 'number').toBe(true)
  expect(JSON.stringify(rows)).not.toContain('hunter2')
  expect(JSON.stringify(rows)).not.toContain('secret-chat-name')

  const [ep, ...others] = episodesOf(rows)
  expect(others).toHaveLength(0)
  expect(ep.steps).toHaveLength(2)
  expect(ep.steps[0].cycle.op).toBe(0) // chose a tool
  expect(ep.steps[0].outcome).toMatchObject({ ran: 1, ok: 1, nxt: 1 }) // it ran, it worked, then the answer was chosen
  expect(ep.steps[1].cycle.op).toBe(1)
  expect(ep.steps[1].outcome).toMatchObject({ ran: 0, ok: -1, nxt: -1 }) // the answer ended the run
  expect(ep.run).toMatchObject({ steps: 2, calls: 1, fails: 0, budget: 0, dep: 0 })
  expect(ep.steps[0].gates).toHaveLength(1) // Auto mode, a tool that only looks: allowed without a check
  expect(ep.steps[0].gates[0]).toMatchObject({ risk: 0, verdict: 0, cause: 1 })
  expect(ep.steps[1].gates).toEqual([])
})

test('with decision notes off, no outcome or run note is kept either', async () => {
  const hub = await turnThroughHub({ traces: false })
  expect(await hub.files.read('traces/rows.json')).toBeNull()
})

test('coverage: who decided the steps, and what a run costs', () => {
  const k = { rn: 1, rl: 0, rs: 5 }
  const rows = [
    { k: 'cycle', op: 0, ...k },
    { k: 'cycle', op: 0, ctl: 3, ...k }, // System 3 ordered a retry
    { k: 'cycle', op: 4, ...k }, // the chat model was consulted for the step
    { k: 'cycle', op: 1, ctl: 2, ...k }, // System 3 handed the step on
    { k: 'cycle', op: 1 }, // an old note with no run key: not counted
    { k: 'run', dep: 0, model: 6, steps: 4, calls: 2, ...k },
    { k: 'run', dep: 1, model: 99, steps: 9, calls: 9, ...k }, // a part of a plan: not a run of its own
  ]
  expect(coverageOf(rows)).toMatchObject({
    decisions: 4,
    system3: 2,
    system2: 1,
    system1: 1,
    system3Share: 0.5,
    runs: 1,
    modelRequestsPerRun: 6,
    stepsPerRun: 4,
    toolCallsPerRun: 2,
  })
  expect(coverageOf([])).toMatchObject({ decisions: 0, system3Share: null, runs: 0, modelRequestsPerRun: null })
})
