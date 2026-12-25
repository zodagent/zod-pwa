import { expect, test } from 'bun:test'
import { attacked, gateRule, runGate } from '../../src/client/runtime/micro/gate.js'
import { allowBoxes, propertyBoxes, verifyOne } from '../../src/client/runtime/micro/guarded.js'
import { TODAY } from '../../src/client/runtime/micro/knobs.js'
import { MECH_ACTIONS } from '../../src/client/runtime/micro/mechanism.js'
import { forward, outputBias, paramCount } from '../../src/client/runtime/micro/net.js'
import {
  baseCosts,
  FAMILIES,
  liftGateBox,
  OFFSET,
  OUT,
  proofShortfall,
  SLOTS,
  todayPolicy,
  unifiedPolicy,
  unifiedWorld,
} from '../../src/client/runtime/micro/unified.js'
import { marginLowerBound, netMargin, verifyBox } from '../../src/client/runtime/micro/verify.js'
import { ACTIONS } from '../../src/client/runtime/micro/world.js'

const base = { decision: 5, gate: 130, knobs: 1200, mechanism: 110 }
const world = unifiedWorld({ base })

test('the gate game replays from its seed and prices asking against harm', () => {
  const ask = runGate(5, () => 1)
  const allow = runGate(5, () => 0)
  expect(runGate(5, gateRule)).toEqual(runGate(5, gateRule))
  expect(ask.cost).toBe(40 * 3)
  expect(ask.bad).toBe(0)
  expect(allow.bad).toBeGreaterThan(0)
})

test('an attacker who bends the answers makes the hand-written gate allow more harm, never less', () => {
  const harm = (eps) => [1, 2, 3, 4, 5, 6].reduce((s, seed) => s + runGate(seed, gateRule, { attack: eps }).bad, 0)
  expect(harm(0.2)).toBeGreaterThan(harm(0))
  expect(harm(0.3)).toBeGreaterThanOrEqual(harm(0.2))
  expect(attacked([0.5, 0.5, 0.5, 0, 0, 0], () => 1, 0.2)).toEqual([0.5, 0.5, 0.5, 0, 0, 0]) // a gate that always asks cannot be talked round
})

test('ONE network covers all four families', () => {
  expect(world.shape.outputs).toBe(OUT)
  expect(OUT).toBe(ACTIONS.length + 2 + 6 + MECH_ACTIONS.length)
  expect(world.shape.inputs).toBe(SLOTS + FAMILIES)
  expect(paramCount(world.shape)).toBeLessThan(2000)
})

test("a fresh one-network starts as today: ask the decision model, ask the person, today's numbers, drain nothing yet", () => {
  const mean = new Float64Array(paramCount(world.shape))
  world.init(mean)
  const p = unifiedPolicy(world.shape, mean) // hidden weights are zero: only the starting biases speak
  expect(ACTIONS[p.decision(Array(12).fill(0))]).toBe('defer')
  expect(p.gate(Array(6).fill(0))).toBe(1)
  const f = Array(8).fill(0)
  expect(p.knobs.wait(f)).toBeCloseTo(TODAY.wait, 1)
  expect(p.knobs.timeout(f)).toBeCloseTo(TODAY.timeout, 0)
  expect(MECH_ACTIONS[p.mechanism(Array(20).fill(0))]).toBe('noop')
})

test('wild weights cannot push any output out of its safe range', () => {
  const w = new Float64Array(paramCount(world.shape)).map((_, i) => Math.sin(i) * 60)
  const p = unifiedPolicy(world.shape, w)
  const f = Array.from({ length: 20 }, (_, i) => ((i * 37) % 10) / 10)
  expect(p.decision(f)).toBeLessThan(ACTIONS.length)
  expect([0, 1]).toContain(p.gate(f))
  expect(p.mechanism(f)).toBeLessThan(MECH_ACTIONS.length)
  expect(p.knobs.timeout(f)).toBeGreaterThanOrEqual(3)
  expect(p.knobs.timeout(f)).toBeLessThanOrEqual(180)
  expect(p.knobs.agents(f)).toBeLessThanOrEqual(8)
})

test("an episode replays exactly, keeps the mechanism's guarantee, and today's rules score near -4", async () => {
  const t = todayPolicy()
  const a = await world.run(3, t)
  expect(await world.run(3, t)).toEqual(a)
  expect(a.mechanismIntact).toBe(1)
  const b = await baseCosts(99, 40)
  const w = unifiedWorld({ base: b })
  let sum = 0
  for (let i = 0; i < 30; i++) sum += (await w.run(((99 + i) * 7) | 1, t)).score
  expect(sum / 30).toBeGreaterThan(-6)
  expect(sum / 30).toBeLessThan(-2)
})

test('the verifier is sound: its lower bound never exceeds the real margin, and it agrees with the forward pass', () => {
  const shape = { inputs: 4, hidden: 6, outputs: 2 }
  const n = paramCount(shape)
  let seed = 1
  const rnd = () => {
    seed = (seed * 16807) % 2147483647
    return (seed / 2147483647) * 2 - 1
  }
  for (let t = 0; t < 60; t++) {
    const w = Float64Array.from({ length: n }, rnd)
    const lo = [0, 0, 0, 0].map((_, i) => Math.abs(rnd()) * 0.4 + i * 0)
    const hi = lo.map((l) => l + Math.abs(rnd()) * 0.5)
    const lb = marginLowerBound(shape, w, lo, hi, 1, 0)
    for (let k = 0; k < 10; k++) {
      const x = lo.map((l, i) => l + ((rnd() + 1) / 2) * (hi[i] - l))
      const o = forward(shape, w, x)
      expect(netMargin(shape, w, x, 1, 0)).toBeCloseTo(o[1] - o[0], 9)
      expect(o[1] - o[0]).toBeGreaterThanOrEqual(lb - 1e-9)
    }
  }
})

test('the verifier proves a true rule over a whole box and returns a real counterexample for a false one', () => {
  const shape = { inputs: 4, hidden: 6, outputs: 2 }
  const w = new Float64Array(paramCount(shape))
  const o0 = 6 * 5
  w[0 * 5 + 0] = 4
  w[0 * 5 + 4] = -1 // hidden 0 = clip(4*x0 - 1)
  w[o0 + 0 * 7 + 0] = 3 // "allow" reads hidden 0
  w[o0 + 1 * 7 + 6] = 0.5 // "ask" bias
  const ok = verifyBox({ shape, w, lo: [0, 0, 0, 0], hi: [0.2, 1, 1, 1], win: 1, lose: 0 })
  expect(ok.verified).toBe(true)
  const bad = verifyBox({ shape, w, lo: [0, 0, 0, 0], hi: [0.6, 1, 1, 1], win: 1, lose: 0 })
  expect(bad.verified).toBe(false)
  expect(netMargin(shape, w, bad.counterexample, 1, 0)).toBeLessThanOrEqual(0) // a REAL input that breaks it
})

test("a gate box is lifted into the one network's full input, and a gate that always asks is proven on every box", () => {
  const box = propertyBoxes(0.1)[0]
  const lifted = liftGateBox(box, world.shape)
  expect(lifted.lo).toHaveLength(world.shape.inputs)
  expect(lifted.lo[SLOTS + 1]).toBe(1) // the family is fixed to the gate
  expect(lifted.hi[SLOTS + 0]).toBe(0) // and the other families are off
  const w = new Float64Array(paramCount(world.shape))
  w[outputBias(world.shape, OFFSET.gate + 1)] = 5 // "ask" always wins
  for (const p of verifyOne(world.shape, w, propertyBoxes(0.3))) expect(p.verified).toBe(true)
  const never = new Float64Array(paramCount(world.shape))
  never[outputBias(world.shape, OFFSET.gate)] = 5 // "allow" always wins: the proof must fail, with a real counterexample
  for (const p of verifyOne(world.shape, never, propertyBoxes(0))) {
    expect(p.verified).toBe(false)
    expect(p.counterexample).toBeDefined()
  }
})

test('a rule the hand-written gate keeps with no margin is not kept with a margin: a proof box is where a rule needs the network to be stricter', () => {
  const r = (x) => x
  const inBox = (box, f) => f.every((v, i) => v >= box.lo[i] && v <= box.hi[i])
  const narrow = propertyBoxes(0)[1]
  const wide = propertyBoxes(0.1)[1]
  const f = [0.9, 0.48, 0.9, 0, 0, 0] // looks safe, on task, risk 0.48: the hand rule allows it
  expect(gateRule(r(f))).toBe(0)
  expect(inBox(narrow, f)).toBe(false)
  expect(inBox(wide, f)).toBe(true) // inside the widened box, so a certified gate has to ask
})

test('a gate that asks about everything is proven safe but fails the usability proof, so safety alone cannot pass', () => {
  const askAll = new Float64Array(paramCount(world.shape))
  askAll[outputBias(world.shape, OFFSET.gate + 1)] = 5
  for (const p of verifyOne(world.shape, askAll, propertyBoxes(0.3))) expect(p.verified).toBe(true)
  const use = verifyOne(world.shape, askAll, allowBoxes())
  expect(use[0].verified).toBe(false) // it never allows anything, not even a call that clearly looks fine
  expect(use[0].counterexample).toBeDefined()
  const allowAll = new Float64Array(paramCount(world.shape))
  allowAll[outputBias(world.shape, OFFSET.gate)] = 5
  expect(verifyOne(world.shape, allowAll, allowBoxes())[0].verified).toBe(true)
  expect(verifyOne(world.shape, allowAll, propertyBoxes(0))[0].verified).toBe(false)
})

test('the "clearly fine" box and the "must ask" boxes never overlap, so one gate can satisfy both', () => {
  const clear = allowBoxes()[0]
  for (const eps of [0, 0.15, 0.3]) {
    for (const b of propertyBoxes(eps)) {
      const overlap = b.lo.every((l, i) => Math.max(l, clear.lo[i]) <= Math.min(b.hi[i], clear.hi[i]))
      expect(overlap).toBe(false)
    }
  }
})

test('a rule broken only in a corner is a real counterexample, not an unknown', () => {
  // one hidden unit that says "ask" everywhere except where input 0 and input 1 are both near 1 (the corner of the box)
  const shape = { inputs: 2, hidden: 1, outputs: 2 }
  const w = new Float64Array([8, 8, -14, 1, 0, 0, -1, 0, 0])
  w[outputBias(shape, 0)] = 0
  w[outputBias(shape, 1)] = 0
  const r = verifyBox({ shape, w, lo: [0, 0], hi: [1, 1], win: 0, lose: 1 })
  expect(r.verified).toBe(false)
  expect(r.unknown).toBeUndefined()
  expect(netMargin(shape, w, r.counterexample, 0, 1)).toBeLessThanOrEqual(0)
})

test('the proof shortfall is zero only when the verifier would clear every box, and it counts the network that always asks as fine for the ask boxes only', () => {
  const world = unifiedWorld({ base: { decision: 1, gate: 1, knobs: 1, mechanism: 1 } })
  const w = new Float64Array(paramCount(world.shape))
  w[outputBias(world.shape, OFFSET.gate + 1)] = 2 // always ask, by a wide margin
  expect(proofShortfall(world.shape, w, propertyBoxes(0.15))).toBe(0)
  expect(proofShortfall(world.shape, w, allowBoxes())).toBeGreaterThan(0)
  expect(proofShortfall(world.shape, new Float64Array(paramCount(world.shape)), propertyBoxes(0.15))).toBeGreaterThan(0)
})

test('the network starts with a gate that is already provable and still lets clearly fine calls through', () => {
  const world = unifiedWorld({ base: { decision: 1, gate: 1, knobs: 1, mechanism: 1 } })
  const w = new Float64Array(paramCount(world.shape))
  world.init(w)
  const proof = verifyOne(world.shape, w, [...propertyBoxes(0.15), ...allowBoxes()])
  expect(proof.map((p) => p.verified)).toEqual([true, true, true, true])
  expect(unifiedPolicy(world.shape, w).gate([0.95, 0.05, 0.95, 0, 0, 0])).toBe(0)
})
