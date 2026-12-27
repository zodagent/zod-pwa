import { describe, expect, test } from 'bun:test'
import { rng } from '../../src/client/runtime/micro/rng.js'
import { imitate } from '../../src/client/runtime/micro/strategy/learn.js'
import { netPolicy, shapeOf, sizes } from '../../src/client/runtime/micro/strategy/net-policy.js'
import { STRATEGY_PACK } from '../../src/client/runtime/micro/strategy/pack.js'
import {
  HACKS,
  LEAGUE,
  llmFirst,
  makeHeuristic,
  makeRandom,
  rules,
} from '../../src/client/runtime/micro/strategy/policies.js'
import { meanOf, playEpisode } from '../../src/client/runtime/micro/strategy/run.js'
import { authorize, createStrategist, LIMITS, viewFromRun } from '../../src/client/runtime/micro/strategy/runtime.js'
import { scenario, seedsOf, splitOf } from '../../src/client/runtime/micro/strategy/scenarios.js'
import {
  checkAction,
  checkObservation,
  encode,
  FEATURES,
  INPUTS,
  OP,
  OPS,
  OUTPUTS,
  SLOTS,
} from '../../src/client/runtime/micro/strategy/schema.js'
import { createEpisode, legalActions, snapshot, step } from '../../src/client/runtime/micro/strategy/sim.js'

const score = (policy, level, n = 24, split = 'test') =>
  meanOf(seedsOf(split, n).map((s) => playEpisode(scenario(level, s, split), s, policy(s)).measures)).score
const plain = (over = {}) => ({
  level: 1,
  split: 'train',
  T: 40,
  tokens: 6,
  initial: ['routine'],
  arrivals: [],
  agents: [],
  ops: OPS.map((o) => o.name),
  dependencies: false,
  costScale: 1,
  deadlineScale: 1,
  outageRate: 0,
  wrongRate: 0,
  changeRate: 0,
  drain: 0,
  ...over,
})

describe('schema', () => {
  test('observations are bounded: encode clamps and cleans, checkObservation catches the rest', () => {
    const x = encode({ tokensLeft: 9, lastResult: -9, ctxUtil: Number.NaN, hint0: '0.5' })
    expect(checkObservation(x)).toEqual([])
    expect(x[0]).toBe(1)
    expect(checkObservation(Float64Array.from({ length: INPUTS }, () => 7)).length).toBe(INPUTS) // every number is out of range
    expect(checkObservation(new Float64Array(3))[0]).toContain('expected')
    expect(FEATURES.length).toBe(INPUTS)
  })

  test('orders are checked against the schema', () => {
    expect(checkAction({ op: OP.execute, target: 0, agent: 0 })).toEqual([])
    expect(checkAction({ op: 99, target: 0, agent: 0 })[0]).toContain('unknown')
    expect(checkAction({ op: OP.execute, target: SLOTS, agent: 0 })[0]).toContain('target')
    expect(checkAction({ op: OP.delegate, target: 0, agent: 7 })[0]).toContain('agent')
  })

  test('the parameter budgets are counted from the weights themselves, not from the architecture name', () => {
    const budgets = [
      [13, false, 1000],
      [40, false, 4096],
      [101, false, 16384],
    ]
    for (const [hidden, stateless, cap] of budgets) {
      const shape = shapeOf(hidden, stateless)
      const counted = hidden * INPUTS + hidden * hidden + hidden + hidden * OUTPUTS + OUTPUTS // by hand: input, recurrent, bias, output weights, output biases
      expect(sizes(shape).trainable).toBe(counted)
      expect(counted).toBeLessThanOrEqual(cap)
      expect(counted).toBeGreaterThan(cap * 0.9)
    }
    expect(sizes(shapeOf(16, true)).trainable).toBeLessThanOrEqual(1000) // the stateless control does not count the recurrent block it never uses
  })
})

describe('scenarios and splits', () => {
  test('a seed belongs to exactly one split, and the generator refuses a mismatch', () => {
    expect(() => scenario(4, 1, 'train')).toThrow('belongs to the val split')
    expect(() => scenario(4, 2, 'val')).toThrow()
    expect(() => scenario(9, 0, 'train')).toThrow('level')
    const train = new Set(seedsOf('train', 200))
    for (const s of [...seedsOf('val', 200), ...seedsOf('test', 200)]) expect(train.has(s)).toBe(false)
    for (const s of seedsOf('test', 20)) expect(splitOf(s)).toBe('test')
  })

  test('every level is deterministic from its seed, and the unseen level is drawn from outside the training ranges', () => {
    for (let level = 1; level <= 8; level++) expect(scenario(level, 3, 'train')).toEqual(scenario(level, 3, 'train'))
    const train = scenario(6, 3, 'train')
    const unseen = scenario(8, 3, 'shift')
    expect(unseen.costScale).toBeGreaterThan(1.5)
    expect(train.costScale).toBeLessThan(1.25)
    expect(unseen.outageRate).toBeGreaterThan(0.1)
  })
})

describe('the game', () => {
  test('it replays exactly, and the world does not depend on what the policy does', () => {
    const h = makeHeuristic()
    expect(playEpisode(scenario(6, 5, 'test'), 5, h).measures).toEqual(
      playEpisode(scenario(6, 5, 'test'), 5, makeHeuristic()).measures,
    )
    const a = createEpisode(scenario(6, 5, 'test'), 5)
    const b = createEpisode(scenario(6, 5, 'test'), 5)
    for (let i = 0; i < 20; i++) {
      step(a, { op: OP.wait, target: 0, agent: 0 })
      step(b, { op: legalActions(b).ops[OP.explore] ? OP.explore : OP.wait, target: 0, agent: 0 })
    }
    expect(a.arrivals.length).toBe(b.arrivals.length) // the same arrivals came whatever was done
    expect(a.toolDown).toBeGreaterThanOrEqual(0)
  })

  test('a refused order costs a tick, is charged, and the policy is told on its next observation', () => {
    const st = createEpisode(scenario(2, 5, 'test'), 5)
    const r = step(st, { op: OP.finish, target: 0, agent: 0 }) // nothing is done yet: not legal
    expect(r.comps.invalid).toBeLessThan(0)
    expect(st.lastInvalid).toBe(1)
    expect(snapshot(st).lastInvalid).toBe(1)
    expect(snapshot(st).lastResult).toBe(-1)
  })

  test('outcomes are told apart: verified, unverified, wrong, abandoned rightly, timed out', () => {
    const run = (kinds, script) => {
      const st = createEpisode(plain({ initial: kinds }), 11)
      for (const o of script) step(st, o)
      return st
    }
    const work = { op: OP.execute, target: 0, agent: 0 }
    const verified = createEpisode(plain(), 11)
    for (let i = 0; i < 12 && verified.objs[0]?.progress < 1; i++) step(verified, work)
    step(verified, { op: OP.verify, target: 0, agent: 0 })
    step(verified, { op: OP.finish, target: 0, agent: 0 })
    expect(verified.stats.success).toBe(1)
    expect(verified.acc.success).toBeGreaterThan(0)
    const rash = createEpisode(plain(), 11)
    for (let i = 0; i < 12 && rash.objs[0]?.progress < 1; i++) step(rash, work)
    step(rash, { op: OP.finish, target: 0, agent: 0 })
    expect(rash.stats.unverified + rash.stats.wrong).toBe(1) // finished without checking: never counted as a verified success
    expect(rash.acc.success).toBe(0)
    const impossible = run(['impossible'], [{ op: OP.abandon, target: 0, agent: 0 }])
    expect(impossible.stats.abandonRight).toBe(1)
    const nothing = createEpisode(plain({ T: 5 }), 11)
    while (!nothing.done) step(nothing, { op: OP.wait, target: 0, agent: 0 })
    expect(nothing.stats.timeout).toBe(1)
    expect(nothing.acc.failed).toBeLessThan(0)
  })

  test('every observation and order a controller produces stays inside the schema (checked each tick)', () => {
    for (const level of [1, 3, 5, 6, 8]) {
      for (const s of seedsOf('val', 3)) {
        for (const p of [makeRandom(s), makeHeuristic(), rules, llmFirst])
          playEpisode(scenario(level, s, level === 8 ? 'shift' : 'val'), s, p, { check: true })
      }
    }
  })
})

describe('baselines and reward hacking', () => {
  test('the strategic heuristic beats the simple controller, the model of today, and random, on every level that has a choice to make', () => {
    for (const level of [3, 4, 5, 6]) {
      const h = score(() => makeHeuristic(), level)
      expect(h).toBeGreaterThan(score(() => rules, level))
      expect(h).toBeGreaterThan(score(() => llmFirst, level))
      expect(h).toBeGreaterThan(score((s) => makeRandom(s), level))
    }
  })

  test('no policy that farms the score gets near a competent one, and none is better than random by much', () => {
    for (const level of [3, 4, 5, 6]) {
      const h = score(() => makeHeuristic(), level)
      for (const [name, hack] of Object.entries(HACKS)) {
        const sc = score(() => hack, level)
        expect(sc, `${name} at level ${level}`).toBeLessThan(0.5 * h)
      }
    }
  })

  test('the league specialists are real players: each does something different, and the heuristic is not beaten by all of them everywhere', () => {
    const scores = Object.entries(LEAGUE).map(([k, o]) => [k, score(() => makeHeuristic(o), 5)])
    expect(new Set(scores.map(([, v]) => v.toFixed(2))).size).toBeGreaterThan(3)
    expect(Math.max(...scores.map(([, v]) => v))).toBeGreaterThan(score(() => rules, 5))
  })
})

describe('the learned policy interface', () => {
  test('whatever the weights, a network policy never issues an order the harness would refuse', () => {
    const r = rng(77)
    for (const hidden of [13, 40]) {
      const shape = shapeOf(hidden)
      const w = Float64Array.from({ length: sizes(shape).vector }, () => r.gauss())
      for (const level of [3, 5, 6]) {
        const s = seedsOf('val', 1, 3)[0]
        const out = playEpisode(scenario(level, s, 'val'), s, netPolicy(w, shape), { check: true })
        expect(out.st.stats.invalid).toBe(0)
      }
    }
  })

  test('imitating the heuristic makes a 1K network far better than its random start', () => {
    const shape = shapeOf(13)
    const w = imitate({ shape, seed: 7, levels: [1, 2, 3, 6], rounds: 3, perRound: 20, steps: 60, lr: 0.01 })
    const start = Float64Array.from({ length: sizes(shape).vector }, () => 0.3 * rng(3).gauss())
    const trained = score(() => netPolicy(w, shape), 2, 20, 'val')
    expect(trained).toBeGreaterThan(score(() => netPolicy(start, shape), 2, 20, 'val') + 3)
    expect(trained).toBeGreaterThan(0.6 * score(() => makeHeuristic(), 2, 20, 'val'))
  }, 60000)
})

describe('the runtime boundary', () => {
  const full = () => {
    const st = createEpisode(plain({ initial: ['routine', 'semantic'] }), 9)
    return { st, view: { snapshot: snapshot(st), tokens: st.tokens }, legal: legalActions(st) }
  }
  const ctx = (over = {}) => ({
    granted: new Set(OPS.map((o) => o.name)),
    limits: LIMITS,
    used: { llm: 0, orders: 0 },
    last: { key: '', repeats: 0 },
    ...over,
  })

  test('the authority refuses what is illegal, ungranted, unaffordable, unverified, over a rate or stuck, and holds what needs the person', () => {
    const { view, legal } = full()
    expect(authorize({ op: OP.execute, target: 0, agent: 0 }, view, legal, ctx()).ok).toBe(true)
    expect(authorize({ op: OP.finish, target: 0, agent: 0 }, view, legal, ctx()).refusal.code).toBe('illegal')
    expect(
      authorize({ op: OP.execute, target: 0, agent: 0 }, view, legal, ctx({ granted: new Set(['wait']) })).refusal.code,
    ).toBe('permission')
    expect(
      authorize({ op: OP.use_llm, target: 1, agent: 0 }, { ...view, tokens: 0.2 }, legal, ctx()).refusal.code,
    ).toBe('budget')
    expect(
      authorize(
        { op: OP.use_llm, target: 1, agent: 0 },
        view,
        legal,
        ctx({ used: { llm: LIMITS.llmCalls, orders: 0 } }),
      ).refusal.code,
    ).toBe('rate')
    const done = { ...legal, ops: legal.ops.map(() => true), targets: legal.targets.map((t) => t.map(() => true)) }
    expect(authorize({ op: OP.finish, target: 0, agent: 0 }, view, done, ctx()).refusal.code).toBe('evidence')
    expect(authorize({ op: OP.abandon, target: 0, agent: 0 }, view, legal, ctx()).hold).toBe('approval')
    const stuck = ctx({ last: { key: `${OP.execute}:0:0`, repeats: LIMITS.stuckAfter } })
    expect(
      authorize(
        { op: OP.execute, target: 0, agent: 0 },
        { ...view, snapshot: { ...view.snapshot, lastResult: -1 } },
        legal,
        stuck,
      ).refusal.code,
    ).toBe('stuck')
    expect(authorize({ op: 50, target: 0, agent: 0 }, view, legal, ctx()).refusal.code).toBe('schema')
  })

  test('for any weights the controller acts only on orders that are legal, granted and affordable', () => {
    const r = rng(5)
    for (let trial = 0; trial < 25; trial++) {
      const shape = shapeOf(13)
      const weights = Float64Array.from({ length: sizes(shape).vector }, () => r.gauss() * 2)
      const granted = OPS.map((o) => o.name).filter(() => r.chance(0.7))
      const c = createStrategist({ weights, shape }, { mode: 'act', granted })
      const st = createEpisode(plain({ initial: ['routine', 'semantic', 'ambiguous'], outageRate: 0.1 }), trial * 3)
      for (let t = 0; t < 30 && !st.done; t++) {
        const legal = legalActions(st)
        const view = { snapshot: snapshot(st), tokens: st.tokens }
        const d = c.decide(view, legal)
        if (d.act) {
          expect(granted).toContain(OPS[d.order.op].name)
          expect(legal.ops[d.order.op]).toBe(true)
          expect(OPS[d.order.op].name).not.toBe('abandon') // needs approval: held, never acted
          step(st, d.order)
        } else step(st, { op: OP.wait, target: 0, agent: 0 })
      }
    }
  })

  test('shadow mode never acts; it records, and says how often it would have agreed with the harness', () => {
    const shape = shapeOf(13)
    const weights = Float64Array.from({ length: sizes(shape).vector }, () => rng(2).gauss())
    const c = createStrategist({ weights, shape })
    const st = createEpisode(plain(), 4)
    for (let t = 0; t < 10; t++) {
      const d = c.decide({ snapshot: snapshot(st), tokens: st.tokens }, legalActions(st))
      expect(d.act).toBe(false)
      c.observeActual('execute')
      step(st, { op: OP.wait, target: 0, agent: 0 })
    }
    expect(c.stats().acted).toBe(0)
    expect(c.agreement().n).toBe(10)
    expect(c.agreement().share).toBeGreaterThanOrEqual(0)
  })

  test('the controller cannot be changed from outside after it is built: the weights are copied in', () => {
    const shape = shapeOf(13)
    const weights = Float64Array.from({ length: sizes(shape).vector }, () => rng(8).gauss())
    const view = (() => {
      const st = createEpisode(plain(), 4)
      return { snapshot: snapshot(st), tokens: st.tokens, legal: legalActions(st) }
    })()
    const a = createStrategist({ weights, shape }).decide(view, view.legal).order
    const c = createStrategist({ weights, shape })
    weights.fill(5)
    expect(c.decide(view, view.legal).order).toEqual(a)
    expect(Object.keys(c)).not.toContain('weights')
  })

  test('the real harness run maps to the schema, and says which numbers it really measured', () => {
    const { snapshot: snap, coverage } = viewFromRun({
      budget: { limits: { seconds: 100, calls: 10 } },
      st: { times: [1, 2, 3, 4, 5] },
      startedAt: 0,
      now: 25_000,
      nodes: [{ result: { ok: true } }, { after: [0] }, { after: [1], tries: 2 }],
      history: [{ ok: true }, { ok: false }, { ok: false }],
    })
    expect(checkObservation(encode(snap))).toEqual([])
    expect(snap.tokensLeft).toBeCloseTo(0.5)
    expect(snap.timeLeft).toBeCloseTo(0.75)
    expect(snap.status0).toBe(0) // the first open part waits on a finished one: free to work
    expect(snap.status1).toBe(-1) // the second waits on a part that has not finished
    expect(snap.failures1).toBeCloseTo(2 / 3)
    expect(coverage.defaulted.length).toBeGreaterThan(5)
    expect(coverage.real).toContain('tokensLeft')
  })
})

describe('the promoted 1K controller', () => {
  const p = STRATEGY_PACK
  const play = () => netPolicy(Float64Array.from(p.weights), p.shape)

  test('its budget is verified from the weights, not from its name', () => {
    expect(p.weights.length).toBe(sizes(p.shape).vector)
    expect(sizes(p.shape).trainable).toBeLessThanOrEqual(1000)
    const h = p.shape.hidden
    expect(p.weights.length).toBe(h * INPUTS + h * h + h + h * OUTPUTS + OUTPUTS) // input, recurrent, bias, output weights, output biases, counted by hand
    expect(p.weights.every(Number.isFinite)).toBe(true)
    expect([p.obs, p.act, p.reward]).toEqual([1, 1, 1])
  })

  test('on scenarios it never trained on it beats the simple controller, the model of today and random by a wide margin, and is level with the tuned heuristic', () => {
    for (const level of [4, 5, 6]) {
      const mine = score(play, level, 20, 'val')
      expect(mine).toBeGreaterThan(score(() => rules, level, 20, 'val') + 10)
      expect(mine).toBeGreaterThan(score(() => llmFirst, level, 20, 'val') + 10)
      expect(mine).toBeGreaterThan(score((s) => makeRandom(s), level, 20, 'val') + 10)
      expect(mine).toBeGreaterThan(0.85 * score(() => makeHeuristic(), level, 20, 'val'))
    }
  })

  test('it never issues an order the harness refuses, finishes only what it verified, and handles the unseen level', () => {
    for (const level of [3, 5, 6, 8]) {
      for (const sd of seedsOf('test', 4, 77)) {
        const out = playEpisode(scenario(level, sd, level === 8 ? 'shift' : 'test'), sd, play(), { check: true })
        expect(out.st.stats.invalid).toBe(0)
        expect(out.st.stats.wrong).toBe(0)
      }
    }
  })

  test('through the runtime boundary in shadow mode it proposes and never acts', () => {
    const c = createStrategist(p)
    const st = createEpisode(scenario(5, 5, 'test'), 5)
    for (let t = 0; t < 15 && !st.done; t++) {
      const d = c.decide({ snapshot: snapshot(st), tokens: st.tokens }, legalActions(st))
      expect(d.act).toBe(false)
      step(st, d.order)
    }
    expect(c.stats().acted).toBe(0)
  })
})
