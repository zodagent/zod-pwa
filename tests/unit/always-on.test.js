import { describe, expect, test } from 'bun:test'
import { F2, FEATURES2, runAlwaysOn, SHAPE2 } from '../../src/client/runtime/micro/always-on.js'
import { createController, createLoop, encode, legalFrom } from '../../src/client/runtime/micro/always-on-controller.js'
import { ALWAYS_ON_PACK } from '../../src/client/runtime/micro/always-on-pack.js'
import { makeRules, SIMPLE, tuneRules } from '../../src/client/runtime/micro/always-on-rules.js'
import { A, ACTIONS, policyFrom, randomLegal } from '../../src/client/runtime/micro/game.js'
import { rng } from '../../src/client/runtime/micro/rng.js'

const seeds = (n, base = 7001) => Array.from({ length: n }, (_, i) => base + 2 * i)
const mean = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length
const score = (mk, n = 60) => mean(seeds(n).map((s) => runAlwaysOn(s, mk(s)).reward))
const named = (f) => Object.fromEntries(FEATURES2.map((n, i) => [n, f[i]]))

describe('always-on game', () => {
  test('the world is the same whatever the policy does', () => {
    const quiet = runAlwaysOn(5, () => A.wait)
    const busy = runAlwaysOn(5, makeRules(SIMPLE))
    expect(busy.real).toBe(quiet.real)
    expect(runAlwaysOn(5, makeRules(SIMPLE))).toEqual(runAlwaysOn(5, makeRules(SIMPLE)))
  })

  test('doing nothing loses every task; the rules do better; random acting is worst', () => {
    const nothing = score(() => () => A.wait)
    const simple = score(() => makeRules(SIMPLE))
    expect(simple).toBeGreaterThan(nothing)
    expect(nothing).toBeGreaterThan(score((s) => randomLegal(s)))
  })

  test('the tuned expert beats the simple rules', () => {
    const { params } = tuneRules({ tries: 80, episodes: 30 })
    expect(score(() => makeRules(params))).toBeGreaterThan(score(() => makeRules(SIMPLE)))
  })

  test('with nothing to do the only free move is to stay quiet; an alert opens accept, dismiss and ask', () => {
    const seen = []
    runAlwaysOn(11, (f, info) => {
      seen.push({ f: Float64Array.from(f), legal: info.legal })
      return A.wait
    })
    const idle = seen.find((s) => s.f[F2.queue] === 0 && s.f[F2.hasTask] === 0)
    expect(idle.legal[A.continue]).toBe(false)
    expect(idle.legal[A.verify]).toBe(false)
    expect(idle.legal[A.wait]).toBe(true)
    const alert = seen.find((s) => s.f[F2.queue] > 0 && s.f[F2.hasTask] === 0)
    for (const op of ['continue', 'finish', 'call_decision']) expect(alert.legal[A[op]]).toBe(true)
  })
})

describe('the controller and its authority', () => {
  test('encode never lets a bad number through', () => {
    const x = encode({ progress: Number.NaN, workLeft: 9, lastResult: -7, ctxUtil: '0.5', queue: undefined })
    expect(x.length).toBe(SHAPE2.inputs)
    expect(x[F2.progress]).toBe(0)
    expect(x[F2.workLeft]).toBe(1)
    expect(x[F2.lastResult]).toBe(-1)
    expect(x[F2.ctxUtil]).toBe(0.5)
    expect(x[F2.queue]).toBe(0)
  })

  test('legalFrom always allows waiting and nothing that was not stated', () => {
    const m = legalFrom({ finish: true })
    expect(m[A.wait]).toBe(true)
    expect(m[A.finish]).toBe(true)
    expect(m.filter(Boolean).length).toBe(2)
  })

  /** A random snapshot, with the evidence flags and the legal mask drawn too. */
  const randomSnapshot = (r) => {
    const snap = Object.fromEntries(
      FEATURES2.map((n) => [n, n === 'lastResult' || n === 'verdict' ? r.next() * 2 - 1 : r.next()]),
    )
    snap.hasTask = r.chance(0.7) ? 1 : 0
    snap.verified = r.chance(0.3) ? 1 : 0
    return snap
  }

  test('whatever the weights, the order is legal, never an unverified finish, and large-model calls stay under the ceiling', () => {
    const r = rng(99)
    for (let trial = 0; trial < 60; trial++) {
      const weights = Float64Array.from({ length: ALWAYS_ON_PACK.parameters }, () => r.gauss() * 2)
      const c = createController({ weights }, { mode: 'act', limits: { llmCalls: 3, windowTicks: 50 } })
      let llm = 0
      for (let t = 0; t < 100; t++) {
        const snap = randomSnapshot(r)
        const legal = ACTIONS.map(() => r.chance(0.6))
        const { order } = c.decide(snap, legal)
        expect(legalFrom(legal)[order.id]).toBe(true)
        if (order.op === 'finish' && snap.hasTask > 0.5) expect(snap.verified).toBeGreaterThan(0.5)
        if (order.op === 'call_llm') llm++
        if (t % 50 === 49) {
          expect(llm).toBeLessThanOrEqual(3)
          llm = 0
        }
      }
    }
  })

  test('a repeated operation that is not working is stopped by the watchdog', () => {
    const weights = new Float64Array(ALWAYS_ON_PACK.parameters)
    weights.fill(0) // all scores equal: ties resolve to the first legal operation, so it repeats
    const c = createController({ weights }, { mode: 'act', limits: { stuckAfter: 4 } })
    const snap = { hasTask: 1, lastResult: -1 }
    const ops = Array.from({ length: 12 }, () => c.decide(snap, { continue: true }).order)
    expect(ops.some((o) => o.forced === 'stuck')).toBe(true)
  })

  test('shadow mode never performs anything; act mode performs only what is not waiting', async () => {
    const calls = []
    const env = {
      snapshot: () => ({ hasTask: 0, queue: 1 / 3, alert: 0.9 }),
      legal: () => ({ continue: true, finish: true }),
      perform: (op) => calls.push(op),
    }
    const pack = { weights: ALWAYS_ON_PACK.weights }
    const shadow = createLoop(createController(pack), env)
    for (let i = 0; i < 5; i++) await shadow.step()
    expect(calls.length).toBe(0)
    const act = createLoop(createController(pack, { mode: 'act' }), env)
    for (let i = 0; i < 5; i++) await act.step()
    expect(calls.length).toBeGreaterThan(0)
    expect(calls).not.toContain('wait')
  })

  test('the loop sleeps longer while it has been quiet, and stops on request', async () => {
    const sleeps = []
    let n = 0
    const env = { snapshot: () => ({}), legal: () => ({}), perform: () => {} }
    const loop = createLoop(createController(ALWAYS_ON_PACK), env, {
      tickMs: 100,
      sleep: async (ms) => {
        sleeps.push(ms)
        if (++n >= 30) loop.stop()
      },
    })
    await loop.start()
    expect(sleeps[0]).toBe(100)
    expect(Math.max(...sleeps)).toBeGreaterThan(100)
    expect(Math.max(...sleeps)).toBeLessThanOrEqual(400)
  })
})

describe('the trained pack', () => {
  const policy = () => policyFrom(Float64Array.from(ALWAYS_ON_PACK.weights), 0, SHAPE2)

  test('it is tiny', () => {
    expect(ALWAYS_ON_PACK.parameters).toBeLessThanOrEqual(1000)
    expect(ALWAYS_ON_PACK.weights.length).toBe(ALWAYS_ON_PACK.parameters)
  })

  test('it beats the simple rules and the tuned expert on seeds it never trained on', () => {
    const { params } = tuneRules({ seed: 5, tries: 150, episodes: 40 })
    const learned = score(policy, 150)
    expect(learned).toBeGreaterThan(score(() => makeRules(SIMPLE), 150) + 10)
    expect(learned).toBeGreaterThan(score(() => makeRules(params), 150))
  })

  test('it never breaks a rule of the game, and it stays quiet when nothing is going on', () => {
    for (const s of seeds(40, 9001)) {
      const r = runAlwaysOn(s, policy())
      expect(r.refusals).toBeLessThan(1)
    }
    let idleTicks = 0
    let idleWaits = 0
    runAlwaysOn(321, (f, info) => {
      const a = policy_(f, info)
      if (f[F2.queue] === 0 && f[F2.hasTask] === 0) {
        idleTicks++
        if (a === A.wait) idleWaits++
      }
      return a
    })
    expect(idleWaits / idleTicks).toBeGreaterThan(0.5)
  })

  test('the controller around the pack plays the game the same way as the bare policy', () => {
    const bare = runAlwaysOn(4001, policy())
    const c = createController(ALWAYS_ON_PACK, { mode: 'act' })
    const wrapped = runAlwaysOn(4001, (f, info) => {
      const { order } = c.decide(named(f), info.legal)
      return order.id
    })
    expect(wrapped.reward).toBeGreaterThan(bare.reward - 3)
    expect(c.stats().forced).toBeLessThan(5)
  })

  test('a long continuous run neither breaks nor drifts', () => {
    const windows = []
    let prev = 0
    runAlwaysOn(99991, policy(), {
      ticks: 24000,
      window: 8000,
      onWindow: (s) => {
        windows.push(s.reward - prev)
        prev = s.reward
      },
    })
    expect(windows.length).toBe(3)
    for (const w of windows) expect(Number.isFinite(w)).toBe(true)
    // Each window is about 33 days of 240 ticks; a healthy policy earns the same in each, give or take luck.
    expect(Math.min(...windows)).toBeGreaterThan(0.6 * Math.max(...windows))
  })
})

const policy_ = (() => {
  let p = null
  return (f, info) => {
    if (info.first || !p) p = policyFrom(Float64Array.from(ALWAYS_ON_PACK.weights), 0, SHAPE2)
    return p(f, info)
  }
})()
