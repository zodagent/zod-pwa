// The learned controller as a Policy: a tiny recurrent (or, as a control, stateless) network whose eighteen outputs are three softmaxes (operation, target, agent)
// over what the harness says is legal. The network never sees the legal list as an input; it can only choose among legal entries, so it cannot emit an invalid order.
import { forwardRnn } from '../net.js'
import { INPUTS, OPS, OUT, OUTPUTS, paramCount } from './schema.js'

/** @param {number} hidden @param {boolean} [stateless] */
export const shapeOf = (hidden, stateless = false) => ({ inputs: INPUTS, hidden, outputs: OUTPUTS, stateless })

/** The weights the architecture is made of: the trainable count (a stateless net does not use its recurrent block), and the vector length. */
export const sizes = (shape) => ({
  trainable: paramCount(shape.hidden, shape.stateless),
  vector: paramCount(shape.hidden, false),
})

const bestOf = (out, lo, mask) => {
  let best = -1
  for (let k = 0; k < mask.length; k++) if (mask[k] && (best < 0 || out[lo + k] > out[lo + best])) best = k
  return best
}

/** The three masks a head sees given the operation it chose: [operations, targets, agents] as one boolean vector over the outputs. */
export function legalVector(legal, op) {
  const v = new Array(OUTPUTS).fill(false)
  const put = (lo, xs) => {
    for (let i = 0; i < xs.length; i++) v[lo + i] = xs[i]
  }
  put(0, legal.ops)
  if (OPS[op]?.target) put(OUT.target[0], legal.targets[op])
  if (OPS[op]?.agent) put(OUT.agent[0], legal.agents)
  return v
}

/** Pick the order the scores say, within the legal entries. */
export function decodeOrder(out, legal) {
  const op = bestOf(out, OUT.ops[0], legal.ops)
  const target = OPS[op].target ? bestOf(out, OUT.target[0], legal.targets[op]) : 0
  const agent = OPS[op].agent ? bestOf(out, OUT.agent[0], legal.agents) : 0
  return { op, target: Math.max(0, target), agent: Math.max(0, agent) }
}

/**
 * A Policy from weights. The network's memory resets on the first tick of an episode.
 * @param {ArrayLike<number>} weights
 * @param {{ inputs: number, hidden: number, outputs: number, stateless?: boolean }} shape
 * @returns {import('./policies.js').Policy}
 */
export function netPolicy(weights, shape) {
  const h = new Float64Array(shape.hidden)
  const out = new Float64Array(shape.outputs)
  return (obs, legal, first) => {
    if (first || shape.stateless) h.fill(0)
    forwardRnn(shape, weights, obs, h, out)
    return decodeOrder(out, legal)
  }
}

/** Sample a head's entry in proportion to its softmax over the legal entries (the exploration a policy gradient needs). */
function sampleHead(out, lo, mask, r) {
  const top = bestOf(out, lo, mask)
  if (top < 0) return -1
  let z = 0
  const p = mask.map((m, k) => (m ? Math.exp(out[lo + k] - out[lo + top]) : 0))
  for (const x of p) z += x
  let u = r.next() * z
  for (let k = 0; k < p.length; k++) {
    u -= p[k]
    if (u <= 0 && mask[k]) return k
  }
  return top
}

/**
 * A Policy that samples its orders, and records every tick (observation, legal vector, the labels it chose) into `log` so a policy gradient can learn from them.
 * @param {{ xs: Float64Array[], legal: boolean[][], ys: number[][] }} log
 */
export function samplingPolicy(weights, shape, r, log) {
  const h = new Float64Array(shape.hidden)
  const out = new Float64Array(shape.outputs)
  return (obs, legal, first) => {
    if (first || shape.stateless) h.fill(0)
    forwardRnn(shape, weights, obs, h, out)
    const op = sampleHead(out, OUT.ops[0], legal.ops, r)
    const target = OPS[op].target ? sampleHead(out, OUT.target[0], legal.targets[op], r) : -1
    const agent = OPS[op].agent ? sampleHead(out, OUT.agent[0], legal.agents, r) : -1
    log.xs.push(Float64Array.from(obs))
    log.legal.push(legalVector(legal, op))
    log.ys.push([op, target >= 0 ? OUT.target[0] + target : -1, agent >= 0 ? OUT.agent[0] + agent : -1])
    return { op, target: Math.max(0, target), agent: Math.max(0, agent) }
  }
}
