import { expect, test } from 'bun:test'
import { createPlans } from '../../src/client/runtime/browser-hub/plans.js'
import { createFileStore, memoryAdapter } from '../../src/client/runtime/browser-hub/store.js'
import { createTraces, cycleRow, numeric } from '../../src/client/runtime/browser-hub/traces.js'

const store = () => createFileStore(memoryAdapter())

test('a trace row keeps numbers and drops everything else, so no text or secret can ride in it', () => {
  const row = numeric({
    a: 1.23456789,
    b: true,
    c: 'what the person typed',
    d: { key: 'sk-secret' },
    e: NaN,
    f: Infinity,
    g: null,
    h: [1],
  })
  expect(row).toEqual({ a: 1.235, b: 1 })
  expect(JSON.stringify(row)).not.toContain('secret')
})

test('traces are kept in a ring, flushed when a run ends, and stopped by the setting', async () => {
  const files = store()
  let settings = {}
  const t = createTraces({ files, getSettings: () => settings, now: () => 5 })
  t.record('cycle', { step: 0, op: 0 })
  t.record('cycle', { step: 1, op: 1 }) // an answer ends the loop: written at once
  const rows = await t.rows('cycle')
  expect(rows.map((r) => r.step)).toEqual([0, 1])
  expect(rows[0]).toMatchObject({ k: 'cycle', t: 5 })
  settings = { traces: false }
  t.record('cycle', { step: 9, op: 1 })
  expect((await t.rows()).length).toBe(2)
  settings = {}
  for (let i = 0; i < 1600; i++) t.record('x', { i })
  expect((await t.rows()).length).toBe(1500) // the ring keeps the latest
  await t.clear()
  expect(await t.rows()).toEqual([])
})

test('a cycle row says what was known and what was decided, as numbers', () => {
  const run = {
    history: [{ gist: 'a' }, { gist: 'b' }, { gist: 'b' }],
    before: 1,
    last: { ok: true, text: 'abcdef', outside: false },
    mode: 'auto: runs without asking',
    recalled: false,
    depth: 0,
  }
  const r = cycleRow(run, 2, { op: 'defer' }, { op: 'call', ms: 420 })
  expect(r).toMatchObject({
    step: 2,
    done: 2,
    lastOk: 1,
    lastLen: 6,
    outside: 0,
    repeats: 2,
    auto: 1,
    firstOp: 4,
    op: 0,
    ms: 420,
  })
  expect(Object.values(r).every((v) => typeof v === 'number')).toBe(true)
})

const saved = { nodes: [{ task: 'a', after: [] }], checks: ['a'] }

test('the very same request reuses its plan without asking the decision model', async () => {
  const files = store()
  const plans = createPlans({ files, getSettings: () => ({}) })
  await plans.remember('Summarise my inbox and file the invoices', saved.nodes, saved.checks)
  let asked = 0
  const decider = {
    judge: async () => {
      asked++
      return { p0: 0.9 }
    },
  }
  const hit = await plans.find('  summarise my INBOX and file the invoices ', decider)
  expect(hit?.nodes).toHaveLength(1)
  expect(asked).toBe(0) // the question was not needed
  expect((await plans.traces.rows('plan_reuse'))[0]).toMatchObject({ exact: 1, judged: 0, reused: 1 })
})

test('a similar request still goes to the decision model, and the outcome is traced; switched off, nothing is reused', async () => {
  const files = store()
  let settings = {}
  const plans = createPlans({ files, getSettings: () => settings })
  await plans.remember('Summarise my inbox and file the invoices', saved.nodes, saved.checks)
  let asked = 0
  const decider = {
    judge: async () => {
      asked++
      return { p0: 0.95 }
    },
  }
  const hit = await plans.find('Summarise my inbox and file the new invoices today', decider)
  expect(asked).toBe(1)
  expect(hit).not.toBeNull()
  const [row] = await plans.traces.rows('plan_reuse')
  expect(row).toMatchObject({ exact: 0, judged: 1, reused: 1 })
  expect(row.best).toBeCloseTo(0.95, 2)
  settings = { planReuse: false }
  expect(await plans.find('Summarise my inbox and file the invoices', decider)).toBeNull()
})
