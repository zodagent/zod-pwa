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
  expect(Object.keys(KINDS)).toEqual(['stuck', 'planReuse', 'step', 'reuse'])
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

const idx = (n) => STEP_SLOTS.indexOf(n)
const NOW = 1_700_000_000_000

test('every step vital says where it comes from, and a vital that is only sometimes real is zero or the stand-in when it is not', () => {
  expect(Object.keys(STEP_SOURCES)).toEqual(STEP_SLOTS)
  expect(
    Object.values(STEP_SOURCES).every(
      ([kind, why]) => ['direct', 'derived', 'partial', 'proxy'].includes(kind) && why.length > 10,
    ),
  ).toBe(true)
  expect(STEP_SLOTS.filter((n) => STEP_SOURCES[n][0] === 'partial')).toEqual(['progress', 'evidence'])
  const r = rng(3)
  for (let i = 0; i < 200; i++) {
    const gists = Array.from({ length: r.int(8) }, () => (r.chance(0.4) ? 'a -> failed: x' : `t${r.int(2)} -> ok: y`))
    const f = stepState(fakeRun(gists, r.chance(0.5) ? { ok: true, text: 'x', outside: false } : null), r.int(30), NOW)
    expect(f[idx('evidence')]).toBe(0) // no plan has run: not known
    expect(f[idx('limited')]).toBe(0) // the provider said nothing
    expect(f[idx('latency')]).toBe(0) // no provider request has finished
  }
})

test("the provider's slow-downs count for a minute, and its own request time is the latency", () => {
  const run = (limits, times) => fakeRun(['a ok'], undefined, { st: { times, limits } })
  const model = (ms) => ({ kind: 'model', ms })
  const base = stepState(run([], [{ kind: 'decision', ms: 9000 }]), 1, NOW)
  expect(base[idx('latency')]).toBe(0) // a slow DECISION is not a slow provider
  const slow = stepState(run([NOW - 5000], [model(2500), { kind: 'decision', ms: 100 }]), 1, NOW)
  expect(slow[idx('latency')]).toBe(0.5)
  expect(slow[idx('limited')]).toBe(0.5) // one wait
  expect(stepState(run([NOW - 5000, NOW - 4000], []), 1, NOW)[idx('limited')]).toBe(1) // two waits
  expect(stepState(run([NOW - 120000], []), 1, NOW)[idx('limited')]).toBe(0) // too long ago
})

test('a plan whose parts have all finished is evidence, and its share is the progress; an unfinished plan is neither', () => {
  const withPlan = (plan) => stepState(fakeRun(['a ok', 'b ok'], undefined, { st: { times: [], plan } }), 2, NOW)
  const half = withPlan({ done: 1, of: 2 })
  expect(half[idx('progress')]).toBe(0.5)
  expect(half[idx('evidence')]).toBe(0)
  const all = withPlan({ done: 3, of: 3 })
  expect(all[idx('progress')]).toBe(1)
  expect(all[idx('evidence')]).toBe(1)
  expect(withPlan({ done: 0, of: 0 })[idx('evidence')]).toBe(0) // an empty plan proves nothing
})

test('the note keeps what the decision model thought of "done" beside the vitals, marked known or not, and the network never sees it', async () => {
  const { traces, policy } = host()
  const run = fakeRun(['a ok'])
  policy.cycle(run, 1, { op: 'call' }, { op: 'call', ms: 5, pDone: 0.7 })
  policy.cycle(run, 2, { op: 'call' }, { op: 'call', ms: 5, pDone: null })
  policy.cycle(run, 3, { op: 'answer' }, { op: 'answer', ms: 5 })
  const rows = await traces.rows('cycle')
  expect(rows.map((r) => r.mdk)).toEqual([0, 1, 0]) // the first has nothing before it; the second knows 0.7; the third's predecessor gave none
  expect(rows[1].md).toBe(0.7)
  expect(rows[2].md).toBe(0) // not known: the flag, not this zero, says so
  expect(rows.every((r) => r.map === MAPPING_VERSION && MAPPING_VERSION === 2)).toBe(true)
  // the vitals the network saw do not contain it: changing the model's estimate changes nothing in them
  const a = stepState(fakeRun(['a ok'], undefined, { modelDone: 0.1 }), 1, NOW)
  const b = stepState(fakeRun(['a ok'], undefined, { modelDone: 0.99 }), 1, NOW)
  expect(a).toEqual(b)
})

const STEP = ['continue', 'retry', 'wait', 'switch', 'escalate', 'finish', 'stop', 'defer']

test('model in charge: it ends a call only when the network leads finish or stop by the margin, and never when the setting is off', () => {
  const net = createRunner(decodeWeights(UNIFIED_PACK))
  const r = rng(11)
  let took = 0
  for (let i = 0; i < 400; i++) {
    const gists = Array.from({ length: r.int(30) }, () => `g${r.int(3)}`)
    const last = { ok: r.int(2) === 1, text: 'x', outside: r.int(2) === 1 }
    const run = () => fakeRun(gists, last, { depth: r.int(2) })
    const a = run()
    const b = structuredClone(a)
    const f = stepState(b, i)
    const pick = net.step(f)
    const call = { op: 'call', name: 'zod_status' }
    const off = host({ traces: false }).policy.cycle(a, i, call, call)
    expect(off).toBe(call) // setting off: the decision model's choice stands
    const on = host({ traces: false, modelInCharge: true, modelCanEnd: true }).policy.cycle(b, i, call, call)
    const ends =
      ['finish', 'stop'].includes(
        ['continue', 'retry', 'wait', 'switch', 'escalate', 'finish', 'stop', 'defer'][pick.best],
      ) && pick.margin >= 0.25
    const defers = STEP[pick.best] === 'defer' && pick.margin >= 0.25
    expect(on !== call).toBe(ends || defers)
    if (ends || defers) {
      took++
      expect(on.op).toBe(ends ? 'answer' : 'defer')
    }
    const noEnd = host({ traces: false, modelInCharge: true }).policy.cycle(structuredClone(a), i, call, call) // may defer but never end
    expect(noEnd === call || noEnd.op === 'defer').toBe(true)
    const ans = { op: 'answer' }
    expect(host({ modelInCharge: true }).policy.cycle(structuredClone(a), i, ans, ans)).toBe(ans) // only a call can be turned into an answer
  }
  console.log('model in charge took over in', took, 'of 400 random states')
})

test('the local model speaks in the chat only when model in charge is on, and says whether it acted', () => {
  const said = []
  const say = (text, ms) => said.push({ text, ms })
  const call = { op: 'call', name: 'zod_status' }
  host({ traces: false }).policy.cycle(fakeRun(['a']), 0, call, call, say)
  expect(said).toHaveLength(0) // off: the network is a silent shadow
  host({ traces: false, modelInCharge: true }).policy.cycle(fakeRun(['a']), 0, call, call, say)
  expect(said).toHaveLength(1)
  expect(said[0].text).toMatch(
    /^System 3: (continue|retry|wait|switch|escalate|finish|stop|defer) \| margin -?\d+\.\d\d \| (watching|took over)[^|]*\| \d+\.\d ms$/,
  )
  expect(said[0].ms).toBeGreaterThanOrEqual(0)
})
