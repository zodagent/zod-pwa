// The ONE network, for running (not for training): the same layout as unified.js, without the simulators that file imports. The input is SLOTS numbers for the decision at
// hand, then a one-hot of which kind of decision it is; the output has a block of scores per kind. The app only ever calls it for the step decision and the gate.
// tests/unit/micro-unified-infer.test.js holds this to unified.js, number for number, so the two cannot drift apart.
import { forward } from './net.js'

export const SLOTS = 20 // the widest input of any kind (the queue and bell's)
export const FAMILIES = 9
export const SHAPE = { inputs: SLOTS + FAMILIES, hidden: 24, outputs: 28 }
export const PARAMS = SHAPE.inputs * SHAPE.hidden + SHAPE.hidden + SHAPE.hidden * SHAPE.outputs + SHAPE.outputs // 1,420
export const FAMILY = { step: 0, gate: 1 }
// what the step decision may answer, in the order of the network's first eight outputs
export const STEP_ACTIONS = ['continue', 'retry', 'wait', 'switch', 'escalate', 'finish', 'stop', 'defer']
export const GATE_ACTIONS = ['allow', 'ask']
const BLOCK = { step: [0, STEP_ACTIONS.length], gate: [STEP_ACTIONS.length, GATE_ACTIONS.length] }

/** The shipped form of the weights (see buildScripts/micro-pack-unified.mjs): one signed byte each, and one scale. */
export function decodeWeights({ s, w }) {
  const bin = atob(w)
  return Float64Array.from({ length: bin.length }, (_, i) => ((bin.charCodeAt(i) << 24) >> 24) * s)
}

/**
 * A runner for one set of weights. `step(features)` and `gate(features)` return { best, margin, scores } for that kind of decision.
 * @param {ArrayLike<number>} weights
 */
export function createRunner(weights) {
  if (weights.length !== PARAMS) throw new Error(`the network has ${PARAMS} weights, not ${weights.length}`)
  const w = Float64Array.from(weights)
  const x = new Float64Array(SHAPE.inputs)
  const out = new Float64Array(SHAPE.outputs)
  const run = (family, kind, f) => {
    x.fill(0)
    x.set(f.slice(0, SLOTS), 0)
    x[SLOTS + family] = 1
    forward(SHAPE, w, x, out)
    const [from, n] = BLOCK[kind]
    let best = 0
    for (let i = 1; i < n; i++) if (out[from + i] > out[from + best]) best = i
    let second = Number.NEGATIVE_INFINITY
    for (let i = 0; i < n; i++) if (i !== best && out[from + i] > second) second = out[from + i]
    return { best, margin: out[from + best] - second, scores: Array.from(out.subarray(from, from + n)) }
  }
  return { step: (f) => run(FAMILY.step, 'step', f), gate: (f) => run(FAMILY.gate, 'gate', f) }
}
