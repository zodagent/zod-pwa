// The shadow adapter: the strategic controller watching the real harness. What it must do: label every input honestly, write numbers only, never throw, never change the run,
// never act, and leave the harness exactly as it was when its setting is off.
import { describe, expect, test } from 'bun:test'
import { createPolicyHost } from '../../src/client/runtime/browser-hub/policy-host.js'
import { createFileStore, memoryAdapter } from '../../src/client/runtime/browser-hub/store.js'
import { createTraces } from '../../src/client/runtime/browser-hub/traces.js'
import { FEATURE_NAMES, INPUTS, OP } from '../../src/client/runtime/micro/strategy/schema.js'
import {
  ACTUAL_OP,
  createShadowTap,
  harnessLegal,
  harnessView,
} from '../../src/client/runtime/micro/strategy/shadow.js'

const gist = (name, ok) => `${name} {} -> ${ok ? 'ok' : 'failed'}: x`
const fakeRun = (gists = [], extra = {}) => ({
  history: gists.map((g) => ({ gist: g })),
  before: 0,
  last: gists.length ? { ok: /-> ok/.test(gists.at(-1)), text: 'x', outside: false } : null,
  objective: 'do the thing',
  mode: 'ask first',
  recalled: false,
  depth: 0,
  decider: {},
  tools: [{}],
  st: {
    times: [
      { kind: 'decision', ms: 400 },
      { kind: 'model', ms: 900 },
    ],
  },
  budget: { limits: { seconds: 300, calls: 80, steps: 40 } },
  ...extra,
})

describe('the observation is labelled, never invented', () => {
  test('every one of the 40 inputs is measured, derived or missing: exactly one of the three', () => {
    const v = harnessView(fakeRun([gist('a', true), gist('b', false)]), { op: 'call', pDone: 0.3 }, { t0: 1000 }, 31000)
    const all = [...v.measured, ...v.derived, ...v.missing]
    expect(all.length).toBe(INPUTS)
    expect(new Set(all).size).toBe(INPUTS)
    expect(all.toSorted()).toEqual(FEATURE_NAMES.toSorted())
    expect(v.measured).toContain('tokensLeft')
    expect(v.measured).toContain('progress0')
    expect(v.derived).toEqual(expect.arrayContaining(['failRate', 'lastResult', 'timeLeft']))
    for (const m of ['freeAgents', 'skills', 'notes', 'ctxUtil', 'clarity0', 'hint0', 'priority0', 'agentEst0'])
      expect(v.missing).toContain(m)
  })

  test('the numbers it does have are right: calls used, failures in a row, the time since the first cycle', () => {
    const v = harnessView(
      fakeRun([gist('a', true), gist('b', false), gist('c', false)]),
      { op: 'call' },
      { t0: 0 },
      150000,
    )
    expect(v.snapshot.tokensLeft).toBeCloseTo(1 - 2 / 80, 9)
    expect(v.snapshot.consecFails).toBeCloseTo(2 / 3, 9)
    expect(v.snapshot.lastResult).toBe(-1)
    expect(v.snapshot.timeLeft).toBeCloseTo(0.5, 9)
    expect(v.snapshot.failures0).toBeCloseTo(2 / 3, 9)
  })

  test("a missing signal is not given a made-up value that looks measured: the decision model's estimate is used only when it gave one", () => {
    const none = harnessView(fakeRun(), { op: 'call' }, { t0: 0 }, 0)
    expect(none.missing).toContain('progress0')
    const some = harnessView(fakeRun(), { op: 'call', pDone: 0.8 }, { t0: 0 }, 0)
    expect(some.measured).toContain('progress0')
    expect(some.snapshot.progress0).toBe(0.8)
  })

  test('the legal list is an approximation, and says the harness can only do part of what the controller can order', () => {
    const l = harnessLegal(fakeRun())
    expect(l.ops[OP.execute]).toBe(true)
    expect(l.ops[OP.finish]).toBe(true)
    for (const name of ['verify', 'recover', 'skill', 'memory', 'consolidate']) expect(l.ops[OP[name]]).toBe(false)
    expect(harnessLegal(fakeRun([], { consults: 3 })).ops[OP.use_llm]).toBe(false)
    expect(harnessLegal(fakeRun([], { planned: true })).ops[OP.delegate]).toBe(false)
    expect(Object.keys(ACTUAL_OP).sort()).toEqual(['answer', 'ask', 'call', 'defer', 'plan'])
  })
})

describe('the tap', () => {
  test('a record is numbers only, carries the whole observation and both the proposal and what the harness did', () => {
    const tap = createShadowTap({ now: () => 5000 })
    const row = tap.observe(fakeRun([gist('a', true)]), 3, { op: 'call', pDone: 0.2 })
    for (const [k, v] of Object.entries(row)) expect(typeof v, k).toBe('number')
    for (let i = 0; i < INPUTS; i++) expect(Number.isFinite(row[`o${i}`])).toBe(true)
    expect(row.aOp).toBe(0)
    expect(row.aMapped).toBe(OP.execute)
    expect(row.pOp).toBeGreaterThanOrEqual(0)
    expect(row.measured + row.derived + row.missing).toBe(INPUTS)
    expect(row.legalApprox).toBe(1)
  })

  test('it never acts: every decision is a proposal, whatever the controller wants', () => {
    const tap = createShadowTap()
    for (let i = 0; i < 40; i++)
      tap.observe(fakeRun(i % 2 ? [gist('a', false)] : []), i, {
        op: ['call', 'answer', 'defer', 'plan', 'ask'][i % 5],
      })
    expect(tap.stats().acted).toBe(0)
    expect(tap.stats().ticks).toBe(40)
    expect(tap.agreement().n).toBe(40)
  })

  test('it never throws, on a run that is not what it expects', () => {
    const tap = createShadowTap()
    for (const bad of [
      null,
      undefined,
      5,
      'x',
      {},
      { history: 'no', st: { times: 7 }, budget: 3 },
      { history: [null, 1, {}], before: Number.NaN },
    ])
      expect(() => tap.observe(bad, 0, { op: 'call' })).not.toThrow()
    expect(tap.observe(fakeRun(), 0, null)).toBeNull()
    expect(tap.observe(fakeRun(), 0, { op: 'surprise', pDone: Number.NaN })).toBeTruthy()
  })

  test('the outcome of a cycle is written on the next one: how it went, and the calls it used', () => {
    let t = 1000
    const tap = createShadowTap({ now: () => t })
    const run = fakeRun()
    tap.observe(run, 0, { op: 'call' })
    run.history.push({ gist: gist('a', true) })
    run.st.times.push({ kind: 'model', ms: 300 }, { kind: 'model', ms: 200 })
    t = 4000
    const row = tap.observe(run, 1, { op: 'answer' })
    expect(row.prevOk).toBe(1)
    expect(row.prevCalls).toBe(2)
    expect(row.prevWallMs).toBe(3000)
  })
})

describe('in the harness', () => {
  const host = (settings) => {
    const files = createFileStore(memoryAdapter())
    const traces = createTraces({ files, getSettings: () => settings })
    return { traces, policy: createPolicyHost({ traces, getSettings: () => settings }) }
  }
  test('switched on it adds a record per cycle and changes nothing the harness decides; switched off it adds nothing', async () => {
    const on = host({ strategistShadow: true })
    const off = host({})
    const d = { op: 'call', name: 'zod_status', args: null }
    const a = on.policy.cycle(fakeRun(), 0, true, { ...d }, () => {})
    const b = off.policy.cycle(fakeRun(), 0, true, { ...d }, () => {})
    expect(a).toEqual(b)
    expect((await on.traces.rows('strategist')).length).toBe(1)
    expect((await off.traces.rows('strategist')).length).toBe(0)
    expect((await on.traces.rows('cycle')).length).toBe(1) // the harness's own note is still written, as before
  })
})
