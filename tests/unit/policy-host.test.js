import { expect, test } from 'bun:test'
import { createPolicyHost, KINDS } from '../../src/client/runtime/browser-hub/policy-host.js'
import {
  MAPPING_VERSION,
  STEP_SLOTS,
  STEP_SOURCES,
  sameRun,
  stepState,
} from '../../src/client/runtime/browser-hub/policy-state.js'
import { createFileStore, memoryAdapter } from '../../src/client/runtime/browser-hub/store.js'
import { createTraces } from '../../src/client/runtime/browser-hub/traces.js'
import { rng } from '../../src/client/runtime/micro/rng.js'
import { createRunner, decodeWeights } from '../../src/client/runtime/micro/unified-infer.js'
import { UNIFIED_PACK } from '../../src/client/runtime/micro/unified-pack.js'

const host = (settings = {}) => {
  const files = createFileStore(memoryAdapter())
  const traces = createTraces({ files, getSettings: () => settings })
  return { files, traces, policy: createPolicyHost({ traces, getSettings: () => settings }) }
}
/** A run as the harness holds it, with `gists` as this run's history. */
const fakeRun = (gists, last = { ok: true, text: 'x', outside: false }, extra = {}) => ({
  history: gists.map((gist) => ({ gist })),
  before: 0,
  last,
  mode: 'ask first',
  recalled: false,
  depth: 0,
  st: { times: [{ kind: 'decision', ms: 800 }] },
  budget: { limits: { calls: 80, steps: 40 } },
  ...extra,
})

test('the "same step four times" rule through the host is exactly the old rule, on any history', () => {
  const { policy } = host()
  const old = (h) => h.length >= 4 && h.slice(-4).every((x) => x.gist === h.at(-1).gist)
  const r = rng(5)
  for (let i = 0; i < 500; i++) {
    const h = Array.from({ length: r.int(9) }, () => ({ gist: `g${r.int(2)}` }))
    expect(policy.decide('stuck', { same: sameRun(h) }) === 1).toBe(old(h))
  }
  expect(sameRun([])).toBe(0)
  expect(sameRun([{ gist: 'a' }, { gist: 'b' }, { gist: 'b' }])).toBe(2)
})

test('a saved plan is reused at 80% and above, as before, and not below', () => {
  const { policy } = host()
  expect([0.79, 0.8, 0.81, 1, 0].map((p) => policy.decide('planReuse', { p }))).toEqual([0, 1, 1, 1, 0])
})

test('the manifest names what each kind reads and may answer, and the learned network is never in charge', () => {
  const { policy } = host()
  expect(Object.keys(KINDS)).toEqual(['stuck', 'planReuse', 'step'])
  expect(KINDS.step.slots).toHaveLength(12)
  expect(KINDS.step.answers).toContain('defer')
  expect(() => policy.decide('step', { f: [] })).toThrow('no rule in charge') // the step decision belongs to the decision model; the network only watches
  expect(() => policy.decide('nope', {})).toThrow()
})

test('the step state is twelve numbers in 0..1, rounded, and it moves the way it should', () => {
  const calm = stepState(fakeRun(['a ok', 'b ok']), 2)
  expect(calm).toHaveLength(STEP_SLOTS.length)
  expect(calm.every((v) => v >= 0 && v <= 1 && Math.round(v * 1000) / 1000 === v)).toBe(true)
  const failing = stepState(
    fakeRun(['a -> failed: x', 'a -> failed: x', 'a -> failed: x'], { ok: false, text: 'e', outside: false }),
    3,
  )
  const idx = (n) => STEP_SLOTS.indexOf(n)
  expect(failing[idx('errStreak')]).toBeGreaterThan(calm[idx('errStreak')])
  expect(failing[idx('repeats')]).toBeGreaterThan(calm[idx('repeats')])
  expect(failing[idx('toolErr')]).toBe(1)
  expect(calm[idx('toolErr')]).toBe(0)
  expect(stepState(fakeRun([], null), 0).every((v) => Number.isFinite(v))).toBe(true) // nothing has happened yet
})

test("each cycle note also holds the network's choice and the numbers it saw, and replays exactly", async () => {
  const { traces, policy } = host()
  const run = fakeRun(['a ok', 'b ok', 'b ok'])
  policy.cycle(run, 3, { op: 'call' }, { op: 'call', ms: 400 })
  const [row] = await traces.rows('cycle')
  expect(row).toMatchObject({ k: 'cycle', step: 3, op: 0 })
  expect(Object.entries(row).every(([k, v]) => k === 'k' || typeof v === 'number')).toBe(true)
  const seen = STEP_SLOTS.map((_, i) => row[`s${i}`])
  expect(seen.every((v) => typeof v === 'number')).toBe(true)
  // the replay: the same weights on the recorded numbers give the recorded answer
  const again = createRunner(decodeWeights(UNIFIED_PACK)).step(seen)
  expect(again.best).toBe(row.net)
  expect(Math.round(again.margin * 1000) / 1000).toBe(row.netMargin)
  expect(row.ver).toBe(Number.parseInt(UNIFIED_PACK.v.slice(0, 8), 16))
  expect(row.map).toBe(MAPPING_VERSION) // which mapping made these numbers
})

test('with notes switched off nothing is kept, and a failing shadow never breaks the run or the note', async () => {
  const off = host({ traces: false })
  off.policy.cycle(fakeRun(['a ok']), 1, { op: 'call' }, { op: 'call', ms: 1 })
  expect(await off.traces.rows()).toEqual([])
  const on = host()
  // the shadow reads run.st.times; the plain note does not: only the shadow fails here
  const broken = fakeRun(['a ok'], undefined, {
    st: {
      get times() {
        throw new Error('no times')
      },
    },
  })
  expect(() => on.policy.cycle(broken, 1, { op: 'call' }, { op: 'call', ms: 1 })).not.toThrow()
  const [row] = await on.traces.rows('cycle')
  expect(row).toMatchObject({ k: 'cycle', step: 1, op: 0 })
  expect(row.net).toBeUndefined() // no shadow answer, but the note is there
})

test('every step vital says where it comes from, and a vital marked absent really is always zero', () => {
  expect(Object.keys(STEP_SOURCES)).toEqual(STEP_SLOTS)
  expect(
    Object.values(STEP_SOURCES).every(
      ([kind, why]) => ['direct', 'derived', 'proxy', 'absent'].includes(kind) && why.length > 10,
    ),
  ).toBe(true)
  const r = rng(3)
  const absent = STEP_SLOTS.map((n, i) => [n, i]).filter(([n]) => STEP_SOURCES[n][0] === 'absent')
  expect(absent.map(([n]) => n)).toEqual(['limited', 'evidence'])
  for (let i = 0; i < 200; i++) {
    const gists = Array.from({ length: r.int(8) }, () => (r.chance(0.4) ? 'a -> failed: x' : `t${r.int(2)} -> ok: y`))
    const f = stepState(
      fakeRun(gists, r.chance(0.5) ? { ok: true, text: 'x', outside: false } : null, { depth: r.int(3) }),
      r.int(30),
    )
    for (const [, idx] of absent) expect(f[idx]).toBe(0)
  }
})
