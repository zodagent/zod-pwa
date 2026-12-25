import { expect, test } from 'bun:test'
import { confidences } from '../../src/client/runtime/browser-hub/decide.js'
import { createPolicyHost } from '../../src/client/runtime/browser-hub/policy-host.js'
import { reuseState } from '../../src/client/runtime/browser-hub/policy-state.js'
import { recordFields } from '../../src/client/runtime/browser-hub/records.js'
import { classOf, createStateStore, hash } from '../../src/client/runtime/browser-hub/state-store.js'
import { createFileStore, memoryAdapter } from '../../src/client/runtime/browser-hub/store.js'
import { createTraces, numeric } from '../../src/client/runtime/browser-hub/traces.js'
import { recordReport } from '../../src/client/runtime/micro/record-report.js'
import { rng } from '../../src/client/runtime/micro/rng.js'

const g = (name, args, result, ok = true) => ({ gist: `${name} ${args} -> ${ok ? 'ok' : 'failed'}: ${result}` })

test('hash is stable and classes group tools by what they touch', () => {
  expect(hash('models_list')).toBe(hash('models_list'))
  expect(hash('a')).not.toBe(hash('b'))
  expect([
    classOf('fs_write'),
    classOf('browser_tabs'),
    classOf('memory_remember'),
    classOf('web_search'),
    classOf('shell_read'),
  ]).toEqual(['files', 'browser', 'memory', 'other', 'shell'])
})

test('the store keeps epochs and freshness, and plan-part lines are skipped', () => {
  const s = createStateStore()
  const h = [
    g('models_list', '{"q":"a"}', 'x'),
    g('fs_write', '{"path":"p"}', 'done'),
    g('models_list', '{"q":"a"}', 'y'),
    { gist: 'part 1 "task": done: ok' },
  ]
  expect(s.sync(h)).toBe(3)
  expect(s.sync(h)).toBe(0) // nothing new
  const f = s.freshness('models_list')
  expect(f).toMatchObject({ age: 0, writesSince: 0, calls: 2, changedRepeats: 1, ok: true })
  expect(s.snapshot()).toMatchObject({ nFacts: 3, calls: 3, writes: 1, e0: 1 }) // one write, in the files class
})

test('the store reproduces the reuse features that are parsed from history lines (so it can replace that parsing)', () => {
  const r = rng(11)
  const names = ['models_list', 'zod_status', 'fs_write', 'web_search']
  for (let trial = 0; trial < 200; trial++) {
    const h = Array.from({ length: 2 + r.int(9) }, () => g(names[r.int(4)], `{"a":${r.int(2)}}`, `r${r.int(3)}`))
    const d = { op: 'call', name: names[r.int(4)], args: { a: r.int(2) } }
    const f = reuseState(h, d)
    const s = createStateStore()
    s.sync(h)
    const fr = s.freshness(d.name)
    expect(!!f).toBe(!!fr)
    if (!f) continue
    // age (steps since, over 10) and writes since (over 3): the store counts only tool-result lines, which is all these histories hold
    expect(f[1]).toBeCloseTo(Math.min(1, fr.age / 10), 2)
    expect(f[2]).toBeCloseTo(Math.min(1, fr.writesSince / 3), 2)
    expect(f[4]).toBeCloseTo(Math.min(1, fr.calls / 4), 2)
  }
})

test('record fields are numbers only, leave out what is unknown, and never carry a name or text', () => {
  const s = createStateStore()
  s.sync([g('models_list', '{"q":"secret words"}', 'private result text')])
  const first = { pTop: 0.9, pSecond: 0.05, nOffered: 12, pStuck: null, pNeeds: 0.1 }
  const fields = recordFields({ op: 'call', name: 'models_list', args: { q: 'secret words' }, missing: [] }, first, s)
  expect(fields.rec).toBe(2)
  expect(fields.pTop).toBe(0.9)
  expect('pStuck' in fields && fields.pStuck !== undefined).toBe(false) // unknown is not zero
  expect(fields.tid).toBe(hash('models_list'))
  const kept = numeric(fields)
  expect(JSON.stringify(kept)).not.toMatch(/secret|private|models_list/)
  expect(Object.values(kept).every((v) => typeof v === 'number')).toBe(true)
  expect(fields.fCalls).toBe(1)
})

test('confidences reads the decision model answers and tolerates their absence', () => {
  const a = {
    next: { type: 'choice', choice: 'x', probabilities: { x: 0.7, y: 0.2, z: 0.1 } },
    stuck: { type: 'noul', noul: 0.3 },
  }
  expect(confidences(a, 3)).toEqual({ pTop: 0.7, pSecond: 0.2, nOffered: 3, pStuck: 0.3, pNeeds: null })
  expect(confidences({}, 0)).toEqual({ pTop: null, pSecond: null, nOffered: 0, pStuck: null, pNeeds: null })
})

test('through the policy host: a cycle note gains v2 fields and the store follows the run history', async () => {
  const files = createFileStore(memoryAdapter())
  const traces = createTraces({ files, getSettings: () => ({}) })
  const policy = createPolicyHost({ traces, getSettings: () => ({}) })
  const history = [g('models_list', '{}', 'a')]
  const run = {
    history,
    before: 0,
    last: { ok: true, text: 'x', outside: false },
    mode: 'ask first',
    recalled: false,
    depth: 0,
    st: { times: [] },
    budget: { limits: { calls: 80, steps: 40 } },
  }
  const d = { op: 'call', name: 'models_list', args: {}, missing: [], pTop: 0.8, pSecond: 0.1, nOffered: 5 }
  policy.cycle(run, 1, d, d)
  history.push(g('models_list', '{}', 'a'))
  policy.cycle(run, 2, d, d)
  const rows = await traces.rows('cycle')
  expect(rows[0]).toMatchObject({ rec: 2, det: 1, pTop: 0.8, nOff: 5, calls: 1 })
  expect(rows[1]).toMatchObject({ rec: 2, calls: 2, fCalls: 2 })
})

test('the record report: coverage, calibration against the next cycle, repeats, and its own limits', () => {
  expect(recordReport([{ k: 'cycle', t: 1, step: 0 }])).toEqual({ cycles: 1, v2: 0 })
  const row = (t, step, extra) => ({ k: 'cycle', t, step, rec: 2, det: 1, op: 0, ...extra })
  const rows = [
    row(1, 0, { pTop: 0.95, tid: 1, lastOk: -1 }),
    row(2, 1, { pTop: 0.4, tid: 1, lastOk: 1, fCalls: 1, fChanged: 1, fWrites: 0, argsKnown: 1 }),
    row(3, 2, { tid: 2, lastOk: 0, fCalls: 1, fChanged: 0, fWrites: 1, argsKnown: 0 }), // no pTop: not counted in any band
    row(4, 3, { pTop: 0.7, lastOk: 1 }),
  ]
  const r = recordReport(rows)
  expect(r.v2).toBe(4)
  expect(r.coverage.pTop).toBe(0.75) // one note has no pTop: unknown is not zero
  const top = r.calibration.find((b) => b.from === 0.9)
  expect(top).toMatchObject({ calls: 1, next: 1, worked: 1 })
  const low = r.calibration.find((b) => b.from === 0.35)
  expect(low).toMatchObject({ calls: 1, next: 1, worked: 0 }) // the next cycle (step 2) says the step failed
  expect(r.repeats).toMatchObject({ n: 2, changedBefore: 0.5, writesSince: 0.5, argsKnown: 0.5 })
  expect(r.limits.length).toBeGreaterThan(2)
})
