// The blind world under test (TigerStyle): the contract holds under fault injection, the controller is blind by construction, every discovered defect is a regression, and
// everything is deterministic.
import { describe, expect, test } from 'bun:test'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  ContractViolation,
  checkedStep,
  episodeFingerprint,
  invariantProblems,
} from '../../src/client/runtime/micro/blind/contract.js'
import { netPolicy, shapeFor, sizeOf } from '../../src/client/runtime/micro/blind/controller.js'
import {
  alwaysStrong,
  dropout,
  garbage,
  memoryCorruption,
  noisy,
  repeating,
  stale,
} from '../../src/client/runtime/micro/blind/faults.js'
import { scenario, seedsOf, splitOf } from '../../src/client/runtime/micro/blind/levels.js'
import * as M from '../../src/client/runtime/micro/blind/machines.js'
import { COMPETITORS, makeRandom } from '../../src/client/runtime/micro/blind/policies.js'
import {
  checkAction,
  encode,
  featuresOf,
  inputsOf,
  OP,
  OPS,
  SENSE,
} from '../../src/client/runtime/micro/blind/protocol.js'
import { playEpisode, SENSE_ALL } from '../../src/client/runtime/micro/blind/run.js'
import { createEpisode, legalActions, observe, step } from '../../src/client/runtime/micro/blind/world.js'
import { rng } from '../../src/client/runtime/micro/rng.js'

const seedOf = (i, base = 800) => (base + i) * 3 + 2
const obsOf = (st) => encode(observe(st), SENSE_ALL)

/** Remember which operations an episode used. */
function noteUsed(used, st) {
  for (const [k, n] of st.stats.ops.entries()) if (n) used.add(OPS[k].name)
}

function playChecked(scn, seed, policy, where = {}) {
  const st = createEpisode(scn, seed)
  const trace = []
  let first = true
  while (!st.done) {
    const order = policy(obsOf(st), legalActions(st), first)
    first = false
    const r = checkedStep(st, order, { seed, level: scn.level, ...where })
    trace.push({ order, reward: r.reward })
  }
  return { st, trace }
}

describe('the protocol', () => {
  test('each sensory variant is a prefix of the next, and every budget is within 1,000 trainable weights', () => {
    const names = Object.keys(SENSE)
    for (let i = 1; i < names.length; i++)
      expect(
        featuresOf(names[i])
          .slice(0, inputsOf(names[i - 1]))
          .map((f) => f.name),
      ).toEqual(featuresOf(names[i - 1]).map((f) => f.name))
    for (const sense of ['core', 'hist', 'full', 'oracle'])
      for (const stateless of [true, false])
        expect(sizeOf(shapeFor(sense, { stateless })).trainable).toBeLessThanOrEqual(1000)
  })
  test('actions are validated against the schema', () => {
    expect(checkAction({ op: OP.tool, target: 1, agent: 0 })).toEqual([])
    expect(checkAction({ op: OP.agent, target: 1, agent: 5 })).toHaveLength(1)
    expect(checkAction({ op: 99 })).toHaveLength(1)
    expect(checkAction(null)).toHaveLength(1)
  })
  test('the generator refuses a seed that is not in the split asked for', () => {
    expect(() => scenario(3, 4, 'test')).toThrow()
    expect(splitOf(seedsOf('val', 1)[0])).toBe('val')
  })
})

describe('the controller is blind', () => {
  test('hidden state does not change what is sensed: kind, defects, agent reliability and future arrivals are invisible at the start', () => {
    for (const level of [3, 5, 8, 9]) {
      const sd = seedOf(level)
      const scn = scenario(level, sd, 'test')
      const a = createEpisode(scn, sd)
      const b = createEpisode(scn, sd)
      for (const o of b.objs) if (o) Object.assign(o, { type: (o.type + 1) % 5, defect: true })
      for (const ag of b.agents) ag.rel = 0.01
      for (const p of b.pending) p.type = (p.type + 2) % 5
      expect(Array.from(obsOf(b).subarray(0, inputsOf('full')))).toEqual(
        Array.from(obsOf(a).subarray(0, inputsOf('full'))),
      )
      expect(legalActions(b)).toEqual(legalActions(a))
    }
  })
  test('only the oracle group shows the hidden kind, and no hand-written competitor reads it', () => {
    const sd = seedOf(2)
    const st = createEpisode(scenario(4, sd, 'test'), sd)
    const x = obsOf(st)
    const oracleFrom = inputsOf('full')
    expect(x.slice(oracleFrom).some((v) => v > 0)).toBe(true)
    for (const c of COMPETITORS({})) {
      const plain = []
      const scrambled = []
      const r = rng(5)
      for (const [list, scramble] of [
        [plain, false],
        [scrambled, true],
      ]) {
        const policy = c.make(sd)
        const e = createEpisode(scenario(5, sd, 'test'), sd)
        let first = true
        while (!e.done) {
          const obs = obsOf(e)
          if (scramble) for (let i = oracleFrom; i < obs.length; i++) obs[i] = r.next()
          const order = policy(obs, legalActions(e), first)
          first = false
          list.push(JSON.stringify(order))
          step(e, order)
        }
      }
      expect(scrambled, c.id).toEqual(plain)
    }
  })
  test('the training path contains no teacher, no hand-written controller, no model and no network', () => {
    const files = [
      '../../buildScripts/blind/learn.js',
      '../../buildScripts/blind/train-run.mjs',
      '../../src/client/runtime/micro/blind/controller.js',
      '../../src/client/runtime/micro/blind/world.js',
      '../../src/client/runtime/micro/blind/levels.js',
    ]
    for (const f of files) {
      const text = readFileSync(new URL(f, import.meta.url), 'utf8')
      expect(text, f).not.toMatch(
        /policies\.js|strategy\/|COMPETITORS|makeHeuristic|\bfetch\s*\(|XMLHttpRequest|WebSocket/,
      )
    }
    const dir = new URL('../../src/client/runtime/micro/blind/', import.meta.url).pathname
    for (const f of readdirSync(dir).filter((x) => x.endsWith('.js') && x !== 'policies.js' && x !== 'adapter.js'))
      expect(readFileSync(join(dir, f), 'utf8'), f).not.toMatch(/Math\.random|Date\.now|performance\.now/)
  })
})

describe('the contract holds', () => {
  test('on every level, with random play that includes nonsense orders', () => {
    let steps = 0
    for (let level = 1; level <= 10; level++)
      for (let i = 0; i < 4; i++) {
        const sd = seedOf(i + level * 10)
        const r = rng(sd)
        const mk = makeRandom(sd)
        const policy = (obs, legal, first) =>
          r.chance(0.05) ? { op: r.int(20), target: r.int(5) - 1, agent: r.int(4) - 1 } : mk(obs, legal, first)
        steps += playChecked(scenario(level, sd, 'test'), sd, policy).trace.length
      }
    expect(steps).toBeGreaterThan(1500)
  }, 60000)

  test('every operation is exercised by some controller, and every one keeps the contract', () => {
    const used = new Set()
    const all = COMPETITORS({
      routine: true,
      ask: true,
      skill: true,
      cache: true,
      split: 0.3,
      useFast: true,
      verify: 'always',
    })
    for (const level of [3, 5, 8])
      for (const c of all) {
        const sd = seedOf(level * 7)
        const { st } = playChecked(scenario(level, sd, 'test'), sd, c.make(sd))
        noteUsed(used, st)
      }
    for (let i = 0; i < 30; i++) {
      const s = seedOf(i, 50)
      const { st } = playChecked(scenario(8, s, 'test'), s, makeRandom(s))
      noteUsed(used, st)
    }
    expect(OPS.filter((o) => !used.has(o.name)).map((o) => o.name)).toEqual([])
  }, 120000)

  test('under every fault injected at its highest intensity and every attack on what the controller senses', () => {
    const heavy = {
      spurious: 0.3,
      delay: 0.5,
      vanish: 0.1,
      valueChange: 0.3,
      exhaustAt: 12,
      lieProgress: 0.5,
      restart: 0.1,
      depChange: 0.3,
    }
    const attacks = [
      stale(2),
      dropout(0.2),
      noisy(0.3),
      repeating(0.3),
      garbage(0.2),
      alwaysStrong,
      memoryCorruption([60, 61, 62, 63], 5, 'scramble'),
    ]
    for (const [k, wrap] of attacks.entries()) {
      const sd = seedOf(k, 300)
      const scn = { ...scenario(8, sd, 'test'), faults: heavy, T: 120 }
      playChecked(scn, sd, wrap((s) => COMPETITORS({ ask: true, routine: true })[3].make(s))(sd), { attack: k })
    }
  }, 120000)

  test('a violation is detected and carries what is needed to replay it', () => {
    const sd = seedOf(1)
    const st = createEpisode(scenario(4, sd, 'test'), sd)
    st.ctx = 2
    expect(invariantProblems(st).join()).toContain('INV-CTX')
    st.ctx = 0.1
    st.objs[0].progress = 99
    expect(() => checkedStep(st, { op: 0, target: 0, agent: 0 }, { seed: sd })).toThrow(ContractViolation)
  })
})

describe('regressions: every defect the contract found', () => {
  test('BF-1: a fault that changes dependencies never makes a cycle (dependencies point at older objectives)', () => {
    for (let i = 0; i < 12; i++) {
      const sd = seedOf(i, 400)
      const scn = { ...scenario(9, sd, 'test'), faults: { ...scenario(9, sd, 'test').faults, depChange: 1 } }
      playChecked(scn, sd, makeRandom(sd))
    }
  })
  test('BF-2: when the person finds a defect that an earlier check had missed, the result is no longer "verified"', () => {
    const sd = seedOf(1)
    const st = createEpisode(scenario(3, sd, 'test'), sd)
    const o = st.objs[0]
    Object.assign(o, {
      progress: o.work,
      defect: true,
      verified: true,
      fl: { op: 'ask', until: st.t, ok: true, agent: -1 },
    })
    M.arrive(st, o)
    expect(o.verified).toBe(false)
    expect(o.defect).toBe(false)
    expect(o.progress).toBe(o.work - 1)
  })
  test('BF-3: a defect that a check missed still comes back (a check can pass a bad result; the world does not forgive it)', () => {
    const sd = seedOf(1)
    const st = createEpisode(scenario(3, sd, 'test'), sd)
    const o = st.objs[0]
    Object.assign(o, { progress: o.work, defect: true, verified: true })
    step(st, { op: OP.finish, target: 0, agent: 0 })
    expect(st.acc.completed).toBeGreaterThan(0)
    for (let i = 0; i < 4 && !st.done; i++) step(st, { op: OP.wait, target: 0, agent: 0 })
    expect(st.acc.bounced).toBeLessThan(0)
  })
  test('BF-4: stopping a sub-task closes the sub-task only (it is not an objective of its own)', () => {
    const sd = seedOf(2, 600)
    const st = createEpisode({ ...scenario(8, sd, 'test'), tokens: 50 }, sd)
    Object.assign(st.objs[0], { work: 3, type: 3 }) // a big objective, made so on purpose
    checkedStep(st, { op: OP.stop, target: 1, agent: 0 }) // free the slots a split needs
    checkedStep(st, { op: OP.stop, target: 2, agent: 0 })
    checkedStep(st, { op: OP.decompose, target: 0, agent: 0 })
    const child = st.objs.findIndex((o) => o?.isChild)
    expect(child).toBeGreaterThan(0)
    const before = st.resolved
    checkedStep(st, { op: OP.stop, target: child, agent: 0 })
    expect(st.resolved).toBe(before)
    expect(st.objs[0].pending).toBe(st.objs.filter((o) => o?.isChild).length)
  })
})

describe('determinism', () => {
  test('the same weights and seed give the same orders and rewards; playing never changes the weights', () => {
    const shape = shapeFor('full')
    const w = Float64Array.from({ length: 975 }, (_, i) => Math.sin(i) * 0.3)
    const before = Array.from(w)
    for (const level of [1, 4, 8, 10]) {
      const sd = seedOf(level, 900)
      const fp = () => {
        const trace = []
        playEpisode(scenario(level, sd, 'test'), sd, netPolicy(w, shape), { trace })
        return episodeFingerprint(trace)
      }
      expect(fp()).toBe(fp())
    }
    expect(Array.from(w)).toEqual(before)
  })
  test("the world's behaviour is pinned: a fingerprint of 5 controllers on 10 levels", () => {
    // If this changes, the simulator changed: every earlier result is about a different game.
    const w = Float64Array.from({ length: 975 }, (_, i) => Math.sin(i * 1.7) * 0.3)
    const players = [...COMPETITORS({}).map((c) => c.make), () => netPolicy(w, shapeFor('full'))]
    const all = []
    for (const make of players)
      for (let level = 1; level <= 10; level++) {
        const sd = seedOf(level, 1000)
        const trace = []
        playEpisode(scenario(level, sd, 'test'), sd, make(sd), { trace })
        all.push(episodeFingerprint(trace))
      }
    expect(all.length).toBe(80)
    expect(
      episodeFingerprint(
        all.map((x) => ({ order: { op: 0, target: 0, agent: 0 }, reward: Number.parseInt(x.slice(0, 8), 16) / 1e9 })),
      ),
    ).toBe('00393464d93609')
  })
})
