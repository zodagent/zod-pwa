// Gradient imitation for the harness game (v1): DAgger rounds on top of rnn-grad.js. Play with the current policy, let the teacher label every state it
// visited, add them to the data, train again. Evolution is good at the common moves but cannot find the rare, threshold-style ones (compress, retrieve,
// change strategy); a gradient on the exact loss does.
import { FAMILIES, policyFrom, runGame, SHAPE, teacher } from './game.js'
import { makeLearner } from './rnn-grad.js'

const learner = makeLearner(SHAPE)
// Which family each collected run plays: the long, failure-heavy recovery runs are where the rare context and recovery states live, so they come up more.
const MIX = [...FAMILIES, 'recovery', 'recovery', 'recovery']

/**
 * Play `n` runs (families in turn) with `weights` (null: the teacher alone) and record, for every state seen, the observation, the legal mask and what the
 * teacher would do there.
 * @param {number[]} seeds
 */
export function collect(seeds, weights, beta) {
  const eps = []
  seeds.forEach((seed, i) => {
    const own = weights ? policyFrom(weights) : null
    const ep = { xs: [], legal: [], ys: [] }
    const decide = (f, info) => {
      ep.xs.push(Float64Array.from(f))
      ep.legal.push(info.legal.slice())
      ep.ys.push(teacher(f, info.legal))
      return own ? own(f, info) : ep.ys.at(-1)
    }
    runGame(seed, decide, { family: MIX[i % MIX.length], imitate: true, beta: own ? beta : 0 })
    eps.push(ep)
  })
  return eps
}

/**
 * DAgger with a gradient. Round 0 learns from the teacher's own runs; every later round plays with the current policy (mixed with the teacher at `beta`),
 * has the teacher label the states it reached, and trains on everything so far. Training seeds are even.
 * @param {{ seed: number, rounds?: number, perRound?: number, steps?: number, lr?: number, onRound?: (r: number, info: { agreement: number, loss: number, states: number }) => void }} o
 */
export function imitate({ seed, rounds = 8, perRound = 100, steps = 250, lr = 0.02, onRound }) {
  const w = learner.initWeights(seed)
  const state = learner.newAdam()
  /** @type {ReturnType<typeof collect>} */
  let data = []
  for (let round = 0; round < rounds; round++) {
    const seeds = Array.from(
      { length: perRound },
      (_, i) => ((seed * 7919 + round * 100003 + i * 2) & 0x7ffffffe) >>> 0,
    )
    data = data.concat(collect(seeds, round === 0 ? null : w, 0.5))
    const info = learner.adam(w, data, steps, lr, state)
    onRound?.(round, { ...info, states: data.reduce((n, e) => n + e.xs.length, 0) })
  }
  return w
}
