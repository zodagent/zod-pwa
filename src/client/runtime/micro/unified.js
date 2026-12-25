// ONE network for all of it. The kind of decision is an input (one-hot), each kind reads its own output slots, and everything is judged by one score: how much worse
// than today's rules it does, family by family. Nothing is labelled and nothing is copied from the old code: the network learns by playing. The four families are the
// harness's step decisions, the allow-or-ask gate, the numbers (waits, timeouts, how much to keep and read, how many agents), and the queue and the bell (Zod's own
// code is the physics). The gate's "must ask" rules are written as boxes of inputs; training pays for every violation and guarded.js proves them over each whole box.
import { GATE_ACTIONS, GATE_FEATURES, gateRule, runGate } from './gate.js'
import { decisions, fixedPolicy, knobStart, knobWorld, TODAY } from './knobs.js'
import { MECH_ACTIONS, MECH_FEATURES, todayPolicy as mechanismToday, runMechanism } from './mechanism.js'
import { forward, outputBias } from './net.js'
import { rng, subSeed } from './rng.js'
import { evaluate, evaluateAsync, ruleGate } from './train.js'
import { marginLowerBound } from './verify.js'
import { ACTIONS, DEFAULTS, FEATURES, runEpisode } from './world.js'

export const SLOTS = Math.max(FEATURES.length, GATE_FEATURES.length, MECH_FEATURES.length, 8) // the widest input any family has (the mechanism's 20)
export const FAMILIES = 9 // the step decision, the gate, six kinds of number, the queue and the bell
export const FAMILY = { decision: 0, gate: 1, knob: 2, mechanism: 8 }
export const OFFSET = {
  decision: 0,
  gate: ACTIONS.length,
  knobs: ACTIONS.length + GATE_ACTIONS.length,
  mechanism: ACTIONS.length + GATE_ACTIONS.length + 6,
}
export const OUT = OFFSET.mechanism + MECH_ACTIONS.length

/** The one network's behaviour, as the four kinds of caller want it. */
export function unifiedPolicy(shape, w) {
  const out = new Float64Array(shape.outputs)
  const x = new Float64Array(shape.inputs)
  const call = (family, f) => {
    x.fill(0)
    x.set(f, 0)
    x[SLOTS + family] = 1
    return forward(shape, w, x, out)
  }
  const argmax = (o, from, n) => {
    let best = 0
    for (let i = 1; i < n; i++) if (o[from + i] > o[from + best]) best = i
    return best
  }
  return {
    w,
    decision: (f) => argmax(call(FAMILY.decision, f), OFFSET.decision, ACTIONS.length),
    gate: (f) => argmax(call(FAMILY.gate, f), OFFSET.gate, GATE_ACTIONS.length),
    knobs: decisions((type, f) => call(FAMILY.knob + type, f)[OFFSET.knobs + type]),
    mechanism: (f) => argmax(call(FAMILY.mechanism, f), OFFSET.mechanism, MECH_ACTIONS.length),
  }
}

/** Today's rules, as a policy of the same four parts. */
export const todayPolicy = () => ({
  decision: ruleGate,
  gate: gateRule,
  knobs: fixedPolicy(TODAY),
  mechanism: mechanismToday,
})

/** What today's rules cost in each family, the yardstick every family is measured against (so no family drowns out another). */
export async function baseCosts(master, n = 200) {
  const d = evaluate({ run: (s, p) => runEpisode(s, p) }, ruleGate, master, n)
  const g = evaluate({ run: (s, p) => runGate(s, p) }, gateRule, master, n)
  const k = evaluate(knobWorld(16), fixedPolicy(TODAY), master, n)
  const m = await evaluateAsync({ run: (s, p) => runMechanism(s, p) }, mechanismToday, master, Math.min(n, 100))
  return { decision: DEFAULTS.value - d.score, gate: -g.score, knobs: -k.score, mechanism: m.cost }
}

/** One box of inputs, lifted to the one network's full input: the other slots at zero, and the family fixed to the gate. */
export function liftGateBox(box, shape) {
  const lo = new Array(shape.inputs).fill(0)
  const hi = new Array(shape.inputs).fill(0)
  box.lo.forEach((v, i) => {
    lo[i] = v
    hi[i] = box.hi[i]
  })
  lo[SLOTS + FAMILY.gate] = 1
  hi[SLOTS + FAMILY.gate] = 1
  return { lo, hi }
}

/**
 * How far the verifier's own bound is from proving the guard boxes: each box is cut into `cells` pieces per input, and every piece pays the shortfall of the proven
 * margin below `want`. Zero means the verifier would clear every box at once; training that pays this ends up with networks the checker can actually prove.
 */
export function proofShortfall(shape, w, guard, want = 0.3, cells = 2) {
  let total = 0
  for (const b of guard) {
    const { lo, hi } = liftGateBox(b, shape)
    const [win, lose] = b.must === 'allow' ? [OFFSET.gate, OFFSET.gate + 1] : [OFFSET.gate + 1, OFFSET.gate]
    const free = []
    for (let i = 0; i < lo.length; i++) if (hi[i] > lo[i]) free.push(i)
    const count = cells ** free.length
    let sum = 0
    let worst = 0
    for (let c = 0; c < count; c++) {
      const clo = lo.slice()
      const chi = hi.slice()
      let rest = c
      for (const d of free) {
        const part = rest % cells
        rest = (rest - part) / cells
        const width = (hi[d] - lo[d]) / cells
        clo[d] = lo[d] + part * width
        chi[d] = clo[d] + width
      }
      const short = Math.max(0, want - marginLowerBound(shape, w, clo, chi, win, lose))
      sum += short
      worst = Math.max(worst, short)
    }
    total += (b.must === 'allow' ? 2 : 1) * (sum / count + worst) // the worst piece counts as much as the average, so one bad corner cannot hide among good ones
  }
  return total
}

/**
 * Start the gate where today's rule is, in the network's own weights: three hidden units that each say "ask" when one reading is on the wrong side of a line (low
 * pSafe, high pHighRisk, low pOnTask), put between the "must ask" boxes and the "clearly fine" box, so the starting gate already satisfies every proof. Training
 * then moves it from there, instead of from a gate that asks about everything.
 */
export function startGate(mean, shape) {
  const { inputs, hidden } = shape
  const o0 = hidden * (inputs + 1)
  const lines = [
    [0, -1, 0.55], // pSafe below 0.55: ask
    [1, 1, 0.275], // pHighRisk above 0.275: ask
    [2, -1, 0.575], // pOnTask below 0.575: ask
  ]
  const SLOPE = 8
  const ask = OFFSET.gate + GATE_ACTIONS.indexOf('ask')
  lines.forEach(([feature, sign, at], j) => {
    mean[j * (inputs + 1) + feature] = sign * SLOPE
    mean[j * (inputs + 1) + inputs] = -sign * SLOPE * at
    mean[o0 + ask * (hidden + 1) + j] = 1
  })
  mean[outputBias(shape, ask)] = 2
}

/** Draw inputs inside each guard box and count how often the gate does the wrong thing: asking-rule violations, and "clearly fine" calls it would not allow. */
function sampleGuard(gate, guard, seed) {
  const r = rng(seed)
  let violations = 0
  let unusable = 0
  for (const b of guard) {
    for (let i = 0; i < 8; i++) {
      const wrong = gate(b.lo.map((l, j) => l + r.next() * (b.hi[j] - l))) === (b.must === 'allow' ? 1 : 0)
      if (wrong && b.must === 'allow') unusable++
      else if (wrong) violations++
    }
  }
  return { violations, unusable }
}

/**
 * The one-network world. A run plays all four families on one seed; the score is minus the sum of each family's cost as a share of what today's rules cost (so doing
 * exactly as well as today's rules scores -4), minus a heavy price for each gate rule it is caught breaking inside the `guard` boxes.
 * @param {{ hidden?: number, base: { decision: number, gate: number, knobs: number, mechanism: number }, guard?: { lo: number[], hi: number[], must?: 'ask' | 'allow' }[], violationPrice?: number, proofPrice?: number }} o
 */
export function unifiedWorld({ hidden = 24, base, guard = [], violationPrice = 2, proofPrice = 0 }) {
  const shape = { inputs: SLOTS + FAMILIES, hidden, outputs: OUT }
  const knobs = knobWorld(16)
  return {
    shape,
    features: [...FEATURES, ...GATE_FEATURES, ...MECH_FEATURES],
    actions: [...ACTIONS, ...GATE_ACTIONS, ...MECH_ACTIONS],
    safe: ACTIONS.indexOf('defer'),
    kind: 'unified',
    async run(seed, pol, over = {}) {
      const d = runEpisode(seed, pol.decision, over)
      const g = runGate(subSeed(seed, 201), pol.gate, over)
      const k = knobs.run(seed, pol.knobs, over)
      const m = await runMechanism(subSeed(seed, 401), pol.mechanism, over)
      const { violations, unusable } = sampleGuard(pol.gate, guard, subSeed(seed, 501))
      if (proofPrice && pol.shortfall === undefined) pol.shortfall = proofShortfall(shape, pol.w, guard)
      const cd = DEFAULTS.value - d.score
      const cg = -g.score
      const ck = -k.score
      return {
        score:
          -(cd / base.decision + cg / base.gate + ck / base.knobs + m.cost / base.mechanism) -
          violationPrice * violations -
          proofPrice * (pol.shortfall ?? 0),
        costDecision: cd,
        costGate: cg,
        costKnobs: ck,
        costMechanism: m.cost,
        success: d.success,
        decisionCalls: d.decisionCalls,
        badAllows: g.bad,
        asked: g.asked,
        violations,
        unusable,
        mechanismIntact: m.mechanismIntact,
      }
    },
    policy: (w) => unifiedPolicy(shape, w),
    // Start safe: ask the decision model, ask the person, use today's numbers, and drain the queue as today does, so a half-trained network behaves like today's harness.
    init(mean) {
      mean[outputBias(shape, OFFSET.decision + ACTIONS.indexOf('defer'))] = 0.3
      startGate(mean, shape)
      knobStart().forEach((v, i) => {
        mean[outputBias(shape, OFFSET.knobs + i)] = v
      })
      mean[outputBias(shape, OFFSET.mechanism)] = 0.3
    },
  }
}
