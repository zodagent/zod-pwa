// The learned controller as a policy: a tiny recurrent (or stateless) network whose outputs are three softmaxes (operation, target, agent) over what the harness says is
// legal. It takes a PREFIX of the observation vector (its sensory variant), keeps its own memory in the hidden state, and can only choose legal entries.
import { forwardRnn } from '../net.js'
import { hiddenFor, inputsOf, OPS, OUT, OUTPUTS, paramCount } from './protocol.js'

/** The shape of a controller for a sensory variant, at the widest hidden layer that fits the budget. */
export function shapeFor(sense, { stateless = false, budget = 1000 } = {}) {
  const inputs = inputsOf(sense)
  return { inputs, hidden: hiddenFor(inputs, stateless, budget), outputs: OUTPUTS, stateless, sense }
}
export const sizeOf = (shape) => ({
  trainable: paramCount(shape.inputs, shape.hidden, shape.stateless),
  vector: paramCount(shape.inputs, shape.hidden, false),
})

const bestOf = (out, lo, mask) => {
  let best = -1
  for (let k = 0; k < mask.length; k++) if (mask[k] && (best < 0 || out[lo + k] > out[lo + best])) best = k
  return best
}

export function decodeOrder(out, legal) {
  const op = bestOf(out, OUT.ops[0], legal.ops)
  const target = OPS[op].target ? bestOf(out, OUT.target[0], legal.targets[op]) : 0
  const agent = OPS[op].agent ? bestOf(out, OUT.agent[0], legal.agents) : 0
  return { op, target: Math.max(0, target), agent: Math.max(0, agent) }
}

/** @param {ArrayLike<number>} weights @param {{ inputs: number, hidden: number, outputs: number, stateless?: boolean }} shape */
export function netPolicy(weights, shape) {
  const h = new Float64Array(shape.hidden)
  const out = new Float64Array(shape.outputs)
  return (obs, legal, first) => {
    if (first || shape.stateless) h.fill(0)
    forwardRnn(shape, weights, obs.subarray(0, shape.inputs), h, out)
    return decodeOrder(out, legal)
  }
}
