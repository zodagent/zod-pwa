import { expect, test } from 'bun:test'
import { createPolicyHost } from '../../src/client/runtime/browser-hub/policy-host.js'
import { MAX_RETRIES, MAX_WAITS, steerOf, steerStep } from '../../src/client/runtime/browser-hub/steer.js'
import { createFileStore, memoryAdapter } from '../../src/client/runtime/browser-hub/store.js'
import { createTraces } from '../../src/client/runtime/browser-hub/traces.js'
import { rng } from '../../src/client/runtime/micro/rng.js'

const tool = (name) => ({ type: 'function', function: { name } })
/** A run whose last step called `name` with `args` and failed (or worked). */
const run = ({ name = 'fs_read', args = { path: 'a' }, ok = false, limits = [], settings = {}, extra = {} } = {}) => ({
  history: [{ gist: `${name} -> ${ok ? 'ok' : 'failed'}: x` }],
  before: 0,
  last: { ok, text: 'x', outside: false },
  mode: 'ask first',
  depth: 0,
  tools: [tool('fs_read'), tool('fs_write'), tool('zod_status')],
  messages: [
    { role: 'user', content: 'go' },
    {
      role: 'assistant',
      content: null,
      tool_calls: [{ id: 'c1', function: { name, arguments: JSON.stringify(args) } }],
    },
    { role: 'tool', tool_call_id: 'c1', content: 'out' },
  ],
  provider: { base: 'x', model: 'big', key: '' },
  st: { times: [], limits, settings, signal: new AbortController().signal },
  budget: { limits: { calls: 80, steps: 40 } },
  ...extra,
})

test('retry: only a failed step that merely looks, a known tool, and at most MAX_RETRIES times', () => {
  const r = run()
  const first = steerOf(r, 'retry')
  expect(first.out).toMatchObject({ op: 'call', name: 'fs_read', args: { path: 'a' } })
  expect(first.ctl).toBe(3)
  for (let i = 1; i < MAX_RETRIES; i++) expect(steerOf(r, 'retry')).not.toBeNull()
  expect(steerOf(r, 'retry')).toBeNull() // the limit

  expect(steerOf(run({ ok: true }), 'retry')).toBeNull() // nothing failed
  expect(steerOf(run({ name: 'fs_write', args: { path: 'a', content: 'x' } }), 'retry')).toBeNull() // a change is never retried on the model's word
  expect(steerOf(run({ name: 'unknown_tool' }), 'retry')).toBeNull() // not on offer
})

test('wait: only while the provider is slowing down, and at most MAX_WAITS times', () => {
  const now = 1_000_000
  expect(steerOf(run(), 'wait', now)).toBeNull() // no slow-down: nothing to wait for
  expect(steerOf(run({ limits: [now - 120_000] }), 'wait', now)).toBeNull() // an old one
  const r = run({ limits: [now - 5_000] })
  const w = steerOf(r, 'wait', now)
  expect(w.out).toMatchObject({ op: 'wait' })
  expect(w.out.ms).toBeGreaterThan(0)
  r.steer.waits = MAX_WAITS
  expect(steerOf(r, 'wait', now)).toBeNull()
})

test('switch: only to a different fallback model, once, and while the provider is slowing down', () => {
  const now = 1_000_000
  const slow = [now - 1_000]
  expect(steerOf(run({ limits: slow }), 'switch', now)).toBeNull() // no fallback set
  const set = { llmFallbackModel: 'small' }
  expect(steerOf(run({ settings: set }), 'switch', now)).toBeNull() // the provider is fine
  const r = run({ limits: slow, settings: set })
  expect(steerOf(r, 'switch', now).out).toMatchObject({ op: 'switch', model: 'small' })
  r.steer.switched = true
  expect(steerOf(r, 'switch', now)).toBeNull() // once per run
  expect(steerOf(run({ limits: slow, settings: { llmFallbackModel: 'big' } }), 'switch', now)).toBeNull() // the same model
})

test('escalate hands the step to the chat model; continue, finish, stop and defer are not steering', () => {
  expect(steerOf(run(), 'escalate').out.op).toBe('defer')
  for (const a of ['continue', 'finish', 'stop', 'defer']) expect(steerOf(run(), a)).toBeNull()
})

test('a wait sleeps and goes round again; a switch changes the model for the rest of the run; a stop in the middle is respected', async () => {
  const shown = []
  const show = (...a) => shown.push(a[1])
  const r = run()
  r.steer = { retries: 0, waits: 0, switched: false }
  const t0 = Date.now()
  expect(await steerStep(r, { op: 'wait', ms: 60, why: 'x' }, show)).toEqual({})
  expect(Date.now() - t0).toBeGreaterThanOrEqual(50)
  expect(r.steer.waits).toBe(1)
  expect(await steerStep(r, { op: 'switch', model: 'small', why: 'x' }, show)).toEqual({})
  expect(r.provider).toEqual({ base: 'x', model: 'small', key: '' })
  expect(r.steer.switched).toBe(true)
  expect(shown).toHaveLength(2)

  const ctl = new AbortController()
  const stopped = run()
  stopped.steer = { retries: 0, waits: 0, switched: false }
  stopped.st.signal = ctl.signal
  ctl.abort()
  await expect(steerStep(stopped, { op: 'wait', ms: 10, why: 'x' }, show)).rejects.toMatchObject({ name: 'AbortError' })
})

const host = (settings) => {
  const files = createFileStore(memoryAdapter())
  const traces = createTraces({ files, getSettings: () => settings })
  return createPolicyHost({ traces, getSettings: () => settings })
}

test('through the host: the new actions happen only with modelInCharge and modelRunsSteps, and every answer is one the harness understands', () => {
  const r = rng(7)
  const seen = new Set()
  for (let i = 0; i < 600; i++) {
    const limits = r.int(2) ? [Date.now() - 1000] : []
    const ok = r.int(2) === 1
    const gists = Array.from({ length: r.int(30) }, () => ({ gist: `g${r.int(3)}` }))
    const mk = () =>
      Object.assign(run({ ok, limits, settings: { llmFallbackModel: 'small' } }), { history: [...gists] })
    const call = { op: 'call', name: 'zod_status' }
    const base = { traces: false, modelInCharge: true }
    expect(host({ traces: false }).cycle(mk(), i, call, call)).toBe(call) // off: the decision model's choice stands
    const noSteer = host(base).cycle(mk(), i, call, call)
    expect(noSteer === call || noSteer.op === 'defer').toBe(true) // the old behaviour, no new actions
    const out = host({ ...base, modelRunsSteps: true }).cycle(mk(), i, call, call)
    expect(['call', 'defer', 'wait', 'switch', 'answer'].includes(out.op)).toBe(true)
    if (out !== call) seen.add(out.op === 'call' ? 'retry' : out.op)
  }
  console.log('System 3 steering took over as:', [...seen].join(', ') || 'never')
})

test('an answer may be checked by the chat model only with steering on, and an ask or a plan is never touched', () => {
  const fresh = () => run()
  const settings = (extra) => ({ traces: false, modelInCharge: true, ...extra })
  const defer = { step: () => ({ best: 7, margin: 1, raw: [] }) } // the lab seam: a player that always says "defer"
  globalThis.__zodStepRunner = defer
  try {
    const answer = { op: 'answer', why: 'x', brief: '' }
    const off = host(settings({})).cycle(fresh(), 0, answer, answer)
    expect(off).toBe(answer) // steering off: an answer stands
    const on = host(settings({ modelRunsSteps: true })).cycle(fresh(), 0, answer, answer)
    expect(on.op).toBe('defer') // steering on: the chat model is asked to check it
    for (const op of ['ask', 'plan']) {
      const d = { op }
      expect(host(settings({ modelRunsSteps: true })).cycle(fresh(), 0, d, d)).toBe(d)
    }
  } finally {
    delete globalThis.__zodStepRunner
  }
})
