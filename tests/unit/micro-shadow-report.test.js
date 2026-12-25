import { expect, test } from 'bun:test'
import { createPolicyHost } from '../../src/client/runtime/browser-hub/policy-host.js'
import { createFileStore, memoryAdapter } from '../../src/client/runtime/browser-hub/store.js'
import { createTraces } from '../../src/client/runtime/browser-hub/traces.js'
import { shadowReport } from '../../src/client/runtime/micro/shadow-report.js'

/** Notes as the host writes them, for runs of `steps` cycles that end in an answer, with `ok` saying whether each step's result worked. */
async function notes(runs, ok = true) {
  const files = createFileStore(memoryAdapter())
  const traces = createTraces({
    files,
    getSettings: () => ({}),
    now: (() => {
      let t = 0
      return () => (t += 1000)
    })(),
  })
  const policy = createPolicyHost({ traces, getSettings: () => ({}) })
  for (let r = 0; r < runs; r++) {
    const gists = []
    for (let step = 0; step < 4; step++) {
      const last = step ? { ok, text: 'x', outside: false } : null
      const run = {
        history: gists.map((gist) => ({ gist })),
        before: 0,
        last,
        mode: 'ask first',
        recalled: false,
        depth: 0,
        st: { times: [{ kind: 'decision', ms: 500 }] },
        budget: { limits: { calls: 80, steps: 40 } },
      }
      policy.cycle(run, step, { op: 'call' }, { op: step === 3 ? 'answer' : 'call', ms: 300 })
      gists.push(`tool${step} -> ${ok ? 'ok' : 'failed'}: out`)
    }
  }
  return traces.rows()
}

test('every note made with the current weights replays to the recorded choice', async () => {
  const r = shadowReport(await notes(10))
  expect(r.shadow).toBe(40)
  expect(r.sameWeights).toBe(40)
  expect(r.replayed).toBe(40)
})

test('notes from other weights are counted apart and are not claimed as replayable', async () => {
  const rows = (await notes(3)).map((x) => ({ ...x, ver: 12345 }))
  const r = shadowReport(rows)
  expect(r.shadow).toBe(12)
  expect(r.sameWeights).toBe(0)
  expect(r.replayed).toBe(0)
})

test('agreement is counted by kind of answer, and the matrix adds up', async () => {
  const r = shadowReport(await notes(10))
  const total = Object.values(r.matrix).reduce((n, row) => n + Object.values(row).reduce((a, b) => a + b, 0), 0)
  expect(total).toBe(r.known)
  expect(r.agreement).toBeGreaterThanOrEqual(0)
  expect(r.agreement).toBeLessThanOrEqual(1)
  expect(r.couldSkip).toBeLessThanOrEqual(r.agreement)
})

test('with no shadow notes it says so instead of inventing numbers', () => {
  expect(shadowReport([])).toEqual({ rows: 0, shadow: 0 })
  expect(shadowReport([{ k: 'cycle', t: 1, op: 0, step: 0 }])).toEqual({ rows: 1, shadow: 0 })
})

test('an outcome that is not known yet is counted as unknown, not as a failure or a success', () => {
  const state = Object.fromEntries(Array.from({ length: 12 }, (_, i) => [`s${i}`, 0]))
  // the network chose "finish" (5) while the decision model chose to call (0); the first has a later cycle that worked, the second has none
  const early = (t, step) => ({ k: 'cycle', t, step, op: 0, net: 5, netMargin: 1, ver: 1, lastOk: 1, ...state })
  const rows = [early(1000, 0), { ...early(2000, 1), net: 0 }, early(900000, 0)]
  const r = shadowReport(rows)
  expect(r.after).toEqual({ premature: 2, known: 1, worked: 1, unknown: 1 })
})

test('notes made with different mappings are counted apart', () => {
  const state = Object.fromEntries(Array.from({ length: 12 }, (_, i) => [`s${i}`, 0]))
  const row = (t, map) => ({
    k: 'cycle',
    t,
    step: 0,
    op: 0,
    net: 0,
    netMargin: 1,
    ver: 1,
    lastOk: 1,
    ...state,
    ...(map ? { map } : {}),
  })
  const r = shadowReport([row(1, 1), row(2, 2), row(3, 2), row(4)])
  expect(r.maps).toEqual({ 1: 2, 2: 2 }) // a note with no mapping field predates the field: mapping 1
})

test('the consequence report counts what the network sees, how much was known, and what model-in-charge did', async () => {
  const { consequenceReport } = await import('../../src/client/runtime/micro/consequence-report.js')
  const row = (t, step, extra = {}) => ({
    k: 'cycle',
    t,
    step,
    net: 0,
    netMargin: 0.5,
    ver: 1,
    map: 2,
    lastOk: 1,
    pk: 0,
    mdk: 0,
    lim: 0,
    ...Object.fromEntries(Array.from({ length: 12 }, (_, i) => [`s${i}`, i === 0 ? 0.5 : 0])),
    ...extra,
  })
  const r = consequenceReport([
    row(1000, 0, { ctl: 2 }),
    row(2000, 1, { pk: 1, lastOk: 1 }),
    row(3000, 0, { ctl: 1, netMargin: 0.1 }),
  ])
  expect(r.shadow).toBe(3)
  expect(r.inputs[0].zero).toBe(0)
  expect(r.inputs[1].zero).toBe(1)
  expect(r.knownness.planRan).toBeCloseTo(1 / 3)
  expect(r.interventions).toEqual({ ended: 1, handed: 1, handedNext: 1, handedWorked: 1 })
  expect(r.margins.atLeast025).toBeCloseTo(2 / 3)
  expect(consequenceReport([]).shadow).toBe(0)
})
