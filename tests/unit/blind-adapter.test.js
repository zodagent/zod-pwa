// The blind adapter: the controller's window onto the real harness. What it must do: build the sensory vector from what a real run exposes and nothing else, never read a
// model's judgement, label every signal, put 0 (never a made-up default) where the harness gives nothing, never throw and never act.
import { describe, expect, test } from 'bun:test'
import { createBlindTap, legalFromRun, senseFromRun } from '../../src/client/runtime/micro/blind/adapter.js'
import { shapeFor } from '../../src/client/runtime/micro/blind/controller.js'
import { featuresOf, OP } from '../../src/client/runtime/micro/blind/protocol.js'

const gist = (name, ok) => `${name} {} -> ${ok ? 'ok' : 'failed'}: x`
const run = (gists = [], extra = {}) => ({
  history: gists.map((g) => ({ gist: g })),
  before: 0,
  objective: 'do it',
  depth: 0,
  tools: [{}],
  st: {
    times: [
      { kind: 'decision', ms: 300 },
      { kind: 'model', ms: 800 },
    ],
  },
  budget: { limits: { seconds: 300, calls: 80, steps: 40 } },
  ...extra,
})

describe('the adapter senses only what a run exposes', () => {
  test('every input is measured, derived, assumed or missing: exactly one of the four', () => {
    const s = senseFromRun(run([gist('a', true), gist('b', false)]), { t0: 0 }, 30000)
    const all = [...s.measured, ...s.derived, ...s.assumed, ...s.missing]
    expect(all.length).toBe(featuresOf('full').length)
    expect(new Set(all).size).toBe(all.length)
    expect(s.measured).toContain('tokensLeft')
    expect(s.missing).toEqual(
      expect.arrayContaining(['value0', 'progress0', 'scale0', 'priceStrong', 'quotaLeft', 'freeAgents']),
    )
    expect(s.assumed).toEqual(['upTool', 'upFast', 'upStrong']) // the protocol has no availability flag for these: a documented gap
  })
  test('a missing signal is 0 and its group flag is off: never a plausible default', () => {
    const s = senseFromRun(run(), { t0: 0 }, 0)
    for (const n of s.missing) expect(s.snapshot[n], n).toBe(0)
    for (const f of ['haveValue', 'haveScale', 'haveProgress', 'havePrice']) expect(s.snapshot[f]).toBe(0)
  })
  test("the decision model's estimate that the work is done is never read: progress stays unavailable", () => {
    const a = senseFromRun(run([], { pDone: 0.95 }), { t0: 0 }, 0)
    const b = senseFromRun(run([]), { t0: 0 }, 0)
    expect(a.snapshot).toEqual(b.snapshot)
    expect(a.snapshot.progress0).toBe(0)
  })
  test('what it does measure is right: calls used, failures in a row, recent outcomes', () => {
    const s = senseFromRun(run([gist('a', true), gist('b', false), gist('c', false)]), { t0: 0 }, 150000)
    expect(s.snapshot.tokensLeft).toBeCloseTo(1 - 2 / 80, 9)
    expect(s.snapshot.consecFails).toBeCloseTo(2 / 3, 9)
    expect(s.snapshot.lastResult).toBe(-1)
    expect(s.snapshot.timeLeft).toBeCloseTo(0.5, 9)
  })
  test('orders with no production counterpart are not legal there', () => {
    const l = legalFromRun(run())
    for (const n of ['verify', 'recover', 'compact', 'learn_skill', 'routine', 'fast', 'stop', 'cache_reuse'])
      expect(l.ops[OP[n]], n).toBe(false)
    expect(l.ops[OP.tool]).toBe(true)
    expect(legalFromRun(run([], { consults: 3 })).ops[OP.strong]).toBe(false)
  })
})

describe('the tap', () => {
  const shape = shapeFor('full')
  const weights = Array.from(
    {
      length:
        shape.inputs * shape.hidden +
        shape.hidden * shape.hidden +
        shape.hidden +
        shape.hidden * shape.outputs +
        shape.outputs,
    },
    (_, i) => Math.sin(i) * 0.3,
  )
  test('a record is numbers only, and the tap never throws on a run that is not what it expects', () => {
    const tap = createBlindTap({ weights, shape })
    const r = tap.observe(run(), 0, { op: 'call' })
    for (const [k, v] of Object.entries(r)) expect(typeof v, k).toBe('number')
    expect(r.measured + r.derived + r.assumed + r.missing).toBe(featuresOf('full').length)
    for (const bad of [null, undefined, 5, {}, { history: 'no', st: { times: 7 }, budget: 3 }])
      expect(() => tap.observe(bad, 0, { op: 'call' })).not.toThrow()
    expect(tap.observe(run(), 0, null)).toBeNull()
  })
})
