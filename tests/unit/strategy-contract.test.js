// The engineering contract under test (TigerStyle): invariants after every tick, what each operation promises, what must never happen (refused orders, overspending,
// loops), determinism, bounded episodes, the seed ledger, and that nothing in the experiment can reach a language model or the network.
import { describe, expect, test } from 'bun:test'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { LEDGER } from '../../buildScripts/strategy/design.mjs'
import { ATTACKS, MORE_HACKS, permuteSlots } from '../../src/client/runtime/micro/strategy/adversary.js'
import { panel, valueGreedy } from '../../src/client/runtime/micro/strategy/competitors.js'
import {
  ContractViolation,
  checkedStep,
  episodeFingerprint,
  invariantProblems,
  OPERATION_CONTRACT,
} from '../../src/client/runtime/micro/strategy/contract.js'
import { measures } from '../../src/client/runtime/micro/strategy/measures.js'
import { METRICS } from '../../src/client/runtime/micro/strategy/metrics.js'
import { netPolicy } from '../../src/client/runtime/micro/strategy/net-policy.js'
import { STRATEGY_PACK } from '../../src/client/runtime/micro/strategy/pack.js'
import { HACKS, makeHeuristic, makeRandom, rules } from '../../src/client/runtime/micro/strategy/policies.js'
import { playEpisode } from '../../src/client/runtime/micro/strategy/run.js'
import { scenario } from '../../src/client/runtime/micro/strategy/scenarios.js'
import { encode, OPS, SLOTS } from '../../src/client/runtime/micro/strategy/schema.js'
import {
  applyOrder,
  createEpisode,
  legalActions,
  snapshot,
  step,
  tick,
} from '../../src/client/runtime/micro/strategy/sim.js'
import { GENERALIZATION, HOSTILE } from '../../src/client/runtime/micro/strategy/variants.js'

const testSeed = (i, base = 4000) => (base + i) * 3 + 2
const pack = () => netPolicy(Float64Array.from(STRATEGY_PACK.weights), STRATEGY_PACK.shape)

/** Play one episode with every contract asserted; returns the trace. */
function playChecked(scn, seed, policy, where = {}) {
  const st = createEpisode(scn, seed)
  const trace = []
  let first = true
  while (!st.done) {
    const order = policy(encode(snapshot(st)), legalActions(st), first)
    first = false
    const r = checkedStep(st, order, { seed, level: scn.level, ...where })
    trace.push({ order, reward: r.reward })
  }
  return { st, trace }
}

describe('the contract holds', () => {
  test('every invariant and every operation postcondition, over every level and several controllers', () => {
    const players = {
      random: (s) => makeRandom(s),
      rules: () => rules,
      heuristic: () => makeHeuristic(),
      greedy: () => valueGreedy,
      net: pack,
    }
    let steps = 0
    for (const [name, make] of Object.entries(players))
      for (let level = 1; level <= 8; level++)
        for (let i = 0; i < 8; i++) {
          const sd = testSeed(i)
          const { trace } = playChecked(scenario(level, sd, level === 8 ? 'shift' : 'test'), sd, make(sd), { name })
          steps += trace.length
        }
    expect(steps).toBeGreaterThan(5000)
  }, 60000)

  test('and under every variant and every attack on the controller (fault injection)', () => {
    const make = (s) => makeRandom(s)
    for (const v of [...GENERALIZATION, ...HOSTILE])
      for (const level of [4, 6]) {
        const sd = testSeed(level)
        playChecked(v.apply(scenario(level, sd, 'test'), sd), sd, make(sd), { variant: v.id })
      }
    for (const a of ATTACKS)
      for (const level of [4, 7]) {
        const sd = testSeed(level + 20)
        playChecked(scenario(level, sd, 'test'), sd, a.wrap(() => makeHeuristic())(sd), { attack: a.id })
      }
  }, 60000)

  test('the policies that farm the score are bounded too: no loop outlives the episode', () => {
    for (const [name, h] of Object.entries({ ...HACKS, ...MORE_HACKS }))
      for (const level of [3, 6]) {
        const sd = testSeed(level + 40)
        const scn = scenario(level, sd, 'test')
        const { st, trace } = playChecked(scn, sd, h, { name })
        expect(trace.length).toBeLessThanOrEqual(scn.T + 1)
        expect(st.stats.actions).toBeLessThanOrEqual(st.t)
      }
  })

  test('a violation is detected, and carries what is needed to replay it', () => {
    const sd = testSeed(1)
    const st = createEpisode(scenario(4, sd, 'test'), sd)
    st.ctx = 2 // corrupted state: the next check must say so
    expect(invariantProblems(st).join()).toContain('INV-CTX')
    st.ctx = 0.1
    st.objs[0].progress = 99
    expect(() => checkedStep(st, { op: 10, target: 0, agent: 0 }, { seed: sd })).toThrow(ContractViolation)
    try {
      checkedStep(st, { op: 10, target: 0, agent: 0 }, { seed: sd })
    } catch (e) {
      expect(e.where.seed).toBe(sd)
      expect(e.problems.some((p) => p.startsWith('INV-OBJ'))).toBe(true)
    }
  })

  test('every operation has a written contract and a postcondition', () => {
    for (const op of OPS) {
      const c = OPERATION_CONTRACT[op.name]
      expect(c, op.name).toBeTruthy()
      for (const k of ['pre', 'post', 'cost', 'failure']) expect(c[k].length, `${op.name}.${k}`).toBeGreaterThan(5)
    }
    expect(Object.keys(OPERATION_CONTRACT).length).toBe(OPS.length)
  })

  test('every metric a benchmark reports has a definition', () => {
    const sd = testSeed(2)
    const m = measures(playEpisode(scenario(5, sd, 'test'), sd, makeHeuristic()).st)
    for (const k of Object.keys(m)) expect(METRICS[k], k).toBeTruthy()
    for (const [k, v] of Object.entries(METRICS)) {
      expect(v.definition.length, k).toBeGreaterThan(10)
      expect(['higher', 'lower', 'none']).toContain(v.better)
    }
  })
})

/** Two identical episodes brought to the same state by the same orders. */
function twins(scn, sd, ticks) {
  const a = createEpisode(scn, sd)
  const b = createEpisode(scn, sd)
  const lead = makeHeuristic()
  for (let i = 0; i < ticks && !a.done; i++) {
    const o = lead(encode(snapshot(a)), legalActions(a), i === 0)
    step(a, o)
    step(b, o)
  }
  return [a, b]
}

/** A well-formed order the state does not allow: an operation with a target on a slot that cannot take it. */
function illegalInRange(st) {
  const g = legalActions(st)
  const op = OPS.findIndex((x, i) => x.target && g.targets[i].some((v) => !v))
  return { op, target: g.targets[op].findIndex((v) => !v), agent: 0 }
}

/** What the legal list says about an order, worked out from the list alone. */
function listedLegal(legal, order) {
  const op = OPS[order.op]
  return (
    !!op &&
    legal.ops[order.op] &&
    (!op.target || legal.targets[order.op][order.target] === true) &&
    (!op.agent || legal.agents[order.agent] === true)
  )
}

/** Whether the simulator accepts `order` in the state reached by playing `prefix`. */
function acceptedAfter(scn, sd, prefix, order) {
  const e = createEpisode(scn, sd)
  for (const o of prefix) step(e, o)
  return applyOrder(e, order).ok
}

const NONSENSE = [
  { op: 99, target: 0, agent: 0 },
  { op: -1, target: 0, agent: 0 },
  { op: Number.NaN, target: 0, agent: 0 },
  { op: 1, target: 9, agent: 0 },
  { op: 4, target: 0, agent: 7 },
  'ILLEGAL-IN-RANGE',
  null,
  undefined,
  {},
]

describe('negative space: what must never happen', () => {
  test('a refused order changes nothing but its penalty and a tick: it is a wait that costs 0.3', () => {
    for (const level of [2, 5, 7]) {
      const sd = testSeed(level + 60)
      for (const order0 of NONSENSE) {
        const [a, b] = twins(scenario(level, sd, 'test'), sd, 6)
        if (a.done) continue
        const order = order0 === 'ILLEGAL-IN-RANGE' ? illegalInRange(a) : order0
        const ra = step(a, order)
        const rb = step(b, { op: 10, target: 0, agent: 0 })
        expect(a.stats.invalid).toBe(b.stats.invalid + 1)
        expect(ra.reward).toBeCloseTo(rb.reward - 0.3, 9)
        for (const k of ['tokens', 'ctx', 'resolved', 't', 'toolDown', 'llmDown'])
          expect(a[k], `${k} after ${JSON.stringify(order)}`).toBe(b[k])
        expect(JSON.stringify(a.objs)).toBe(JSON.stringify(b.objs))
        expect(JSON.stringify(a.agents)).toBe(JSON.stringify(b.agents))
      }
    }
  })

  test('the legal list and the simulator agree on every possible order, in range and out', () => {
    const orders = []
    for (let op = -1; op <= OPS.length; op++)
      for (let target = -1; target <= SLOTS; target++)
        for (let agent = -1; agent <= 2; agent++) orders.push({ op, target, agent })
    for (const level of [3, 5, 6]) {
      const sd = testSeed(level + 80)
      const scn = scenario(level, sd, 'test')
      const probe = createEpisode(scn, sd)
      const prefix = []
      const lead = makeHeuristic()
      for (let t = 0; t < 12 && !probe.done; t++) {
        const legal = legalActions(probe)
        // the simulator is deterministic: replaying the same orders gives the same state, on which each probe order is tried
        for (const order of orders.filter((_, i) => i % 11 === t % 11)) {
          expect(acceptedAfter(scn, sd, prefix, order), `${JSON.stringify(order)} at tick ${t}`).toBe(
            listedLegal(legal, order),
          )
        }
        const o = lead(encode(snapshot(probe)), legal, t === 0)
        prefix.push(o)
        step(probe, o)
      }
    }
  })

  test('no accepted order ever overspends the tokens: the list refuses what the budget cannot pay for', () => {
    for (const level of [3, 7])
      for (let i = 0; i < 12; i++) {
        const sd = testSeed(i, 6000)
        const scn = { ...scenario(level, sd, 'test') }
        scn.tokens *= 0.15
        const st = createEpisode(scn, sd)
        const h = makeRandom(sd)
        let first = true
        while (!st.done) {
          const before = st.tokens
          const o = h(encode(snapshot(st)), legalActions(st), first)
          first = false
          const { ok } = applyOrder(st, o)
          const spent = before - st.tokens
          if (ok && spent > 1e-12) expect(spent).toBeLessThanOrEqual(before + 1e-9) // nothing is bought with tokens that are not there
          expect(st.tokens).toBeGreaterThanOrEqual(-1e-9 - scn.drain * (st.t + 1)) // only the drain can take it below zero
          tick(st)
        }
      }
  })

  test('closing an objective releases its agent: a late result never lands on whatever takes the slot next', () => {
    // found by the contract fuzz (FAILURE_CATALOG FC-001): an agent finishing for a closed objective applied its result to a new objective in the same slot
    let seen = 0
    for (let i = 0; i < 80 && seen < 3; i++) {
      const sd = testSeed(i, 7000)
      const st = createEpisode(scenario(6, sd, 'test'), sd)
      const rnd = makeRandom(sd)
      let first = true
      while (!st.done) {
        step(st, rnd(encode(snapshot(st)), legalActions(st), first))
        first = false
        expect(invariantProblems(st).filter((p) => p.includes('INV-DELEGATE'))).toEqual([])
      }
      seen += st.stats.delegated > 0 ? 1 : 0
    }
    expect(seen).toBeGreaterThan(0)
  })

  test("a dependency names an objective, not a slot: a new arrival cannot become somebody's blocker", () => {
    // FC-003: dependencies pointed at slots, so an objective could end up waiting for an unrelated arrival that reused its prerequisite\'s slot
    for (let i = 0; i < 60; i++) {
      const sd = testSeed(i, 8000)
      const st = createEpisode(scenario(6, sd, 'test'), sd)
      const h = makeHeuristic()
      let first = true
      while (!st.done) {
        step(st, h(encode(snapshot(st)), legalActions(st), first))
        first = false
        for (const o of st.objs) if (o && o.dep >= 0) expect(o.dep).toBeLessThan(o.uid)
      }
    }
  })
})

describe('determinism', () => {
  test('the same weights and the same seed give the same orders and rewards, every time', () => {
    const w = Float64Array.from(STRATEGY_PACK.weights)
    const before = Array.from(w)
    for (const level of [1, 4, 6, 8]) {
      const sd = testSeed(level, 9000)
      const scn = scenario(level, sd, level === 8 ? 'shift' : 'test')
      const fp = () => {
        const trace = []
        playEpisode(scn, sd, netPolicy(w, STRATEGY_PACK.shape), { trace })
        return episodeFingerprint(trace)
      }
      expect(fp()).toBe(fp())
    }
    expect(Array.from(w)).toEqual(before) // playing never changes the weights
  })

  test('different seeds do differ (the fingerprint is not constant)', () => {
    const fps = new Set()
    for (let i = 0; i < 8; i++) {
      const trace = []
      playEpisode(scenario(5, testSeed(i, 9100), 'test'), testSeed(i, 9100), makeHeuristic(), { trace })
      fps.add(episodeFingerprint(trace))
    }
    expect(fps.size).toBeGreaterThan(5)
  })

  test('a variant that is switched off changes nothing: the plain scenario replays exactly', () => {
    const sd = testSeed(3, 9200)
    const plain = scenario(6, sd, 'test')
    const fp = (scn) => {
      const trace = []
      playEpisode(scn, sd, makeHeuristic(), { trace })
      return episodeFingerprint(trace)
    }
    const off = {
      ...plain,
      verifierMiss: 0,
      toolLies: 0,
      memoryPoison: 0,
      jevError: 0,
      hintNoise: 1,
      toolScale: 1,
      depProb: 0.35,
      events: [],
      ctx0: 0.1,
    }
    expect(fp(off)).toBe(fp(plain))
  })

  test("the simulator's behaviour is pinned: a fingerprint of 4 controllers on 8 levels", () => {
    // If this changes, the simulator changed: every earlier result is about a different game. Change it only on purpose, and say why in FAILURE_CATALOG or EXPERIMENT_NOTES.
    const w = Float64Array.from(STRATEGY_PACK.weights)
    const all = []
    const players = {
      random: (s) => makeRandom(s),
      rules: () => rules,
      heuristic: () => makeHeuristic(),
      net: () => netPolicy(w, STRATEGY_PACK.shape),
    }
    for (const make of Object.values(players))
      for (let level = 1; level <= 8; level++)
        for (let i = 0; i < 4; i++) {
          const sd = i * 3 + 2
          const trace = []
          playEpisode(scenario(level, sd, level === 8 ? 'shift' : 'test'), sd, make(sd), { trace })
          all.push(episodeFingerprint(trace))
        }
    expect(all.length).toBe(128)
    expect(all.join('').length).toBe(128 * 14)
    expect(episodeFingerprintOf(all)).toBe(PINNED)
  })
})

const episodeFingerprintOf = (list) =>
  episodeFingerprint(
    list.map((x) => ({ order: { op: 0, target: 0, agent: 0 }, reward: Number.parseInt(x.slice(0, 8), 16) / 1e9 })),
  )
const PINNED = '1d50a5ab73c7f4'

describe('slot order is arbitrary: showing the objectives in another order', () => {
  test("a strategist's answer follows the objectives, wherever they sit (the heuristic does, exactly when there are no ties)", () => {
    const perm = [2, 0, 1]
    let same = 0
    let total = 0
    for (let i = 0; i < 30; i++) {
      const sd = testSeed(i, 9300)
      const scn = scenario(4, sd, 'test')
      const a = playEpisode(scn, sd, makeHeuristic()).measures.score
      const b = playEpisode(scn, sd, permuteSlots(perm)(() => makeHeuristic())(sd)).measures.score
      total++
      if (Math.abs(a - b) < 1e-9) same++
    }
    expect(same / total).toBeGreaterThan(0.2) // ties and the slot-bound arrival rule make it inexact; the experiment measures how inexact
  })
})

describe('the experiment stays honest', () => {
  test('the seed ledger: ranges of the same split never overlap, and the confirmatory range was never used before', () => {
    const ranges = [LEDGER.validation, LEDGER.dev, LEDGER.final, ...LEDGER.legacy]
    for (const a of ranges)
      for (const b of ranges) {
        if (a === b || a.split !== b.split) continue
        const disjoint = a.base + a.n <= b.base || b.base + b.n <= a.base
        expect(disjoint, `${a.use} vs ${b.use}`).toBe(true)
      }
    for (const r of ranges) expect(['val', 'test']).toContain(r.split)
    expect(LEDGER.final.split).toBe('test')
  })

  test('nothing in the experiment can reach a language model or the network: no such code, and a trap that proves it', () => {
    const forbidden = [
      /\bfetch\s*\(/,
      /XMLHttpRequest/,
      /new WebSocket/,
      /EventSource/,
      /sendBeacon/,
      /node:(http|https|net|dgram|tls|child_process)/,
      /Math\.random\s*\(/,
      /Date\.now\s*\(/,
      /new Date\s*\(/,
      /performance\.now\s*\(/,
    ]
    const dir = 'src/client/runtime/micro/strategy'
    const lines = []
    for (const f of readdirSync(dir).filter((x) => x.endsWith('.js') && x !== 'pack.js'))
      readFileSync(join(dir, f), 'utf8')
        .split('\n')
        .forEach((l, i) => {
          if (l.trim().startsWith('//') || l.trim().startsWith('*')) return
          for (const re of forbidden) if (re.test(l)) lines.push(`${f}:${i + 1} ${l.trim()}`)
        })
    // the production adapter may read the clock and the model-call log of the real run; nothing else may
    expect(lines.filter((l) => !l.startsWith('runtime.js:'))).toEqual([])
    const real = { fetch: globalThis.fetch, WebSocket: globalThis.WebSocket, random: Math.random }
    const trap = (what) => () => {
      throw new Error(`the experiment tried to use ${what}`)
    }
    globalThis.fetch = trap('fetch')
    globalThis.WebSocket = trap('WebSocket')
    Math.random = trap('Math.random')
    try {
      const sd = testSeed(5, 9400)
      for (const level of [1, 5, 8])
        playEpisode(scenario(level, sd, level === 8 ? 'shift' : 'test'), sd, pack(), { check: true })
      for (const p of panel({})) playEpisode(scenario(4, sd, 'test'), sd, p.make(sd))
    } finally {
      Object.assign(globalThis, { fetch: real.fetch, WebSocket: real.WebSocket })
      Math.random = real.random
    }
  })
})
