// Learning for the always-on game: imitate a rule set with DAgger rounds (gradient, label-smoothed so no move is buried), then search on the game's own reward
// (evolution, from the imitated weights). Imitation gives a sane start; only the reward can make the policy better than the rules it started from.
import { FEATURES2, runAlwaysOn, SHAPE2 } from './always-on.js'
import { A, ACTIONS, policyFrom } from './game.js'
import { rng } from './rng.js'
import { makeLearner } from './rnn-grad.js'

export const learner2 = makeLearner(SHAPE2)
export const PARAMS2 = learner2.params

/**
 * Play runs with `weights` mixed with the rules at rate `beta` (weights null: the rules alone) and record every state, its legal mask and what the rules
 * would do there. The policy's memory is stepped every tick, mixed in or not.
 * @param {number[]} seeds
 * @param {Float64Array | null} weights
 * @param {(f: Float64Array, info: { legal: boolean[], first: boolean }) => number} rules
 */
export function collect(seeds, weights, rules, beta, ticks) {
  return seeds.map((seed) => {
    const own = weights ? policyFrom(weights, 0, SHAPE2) : null
    const mix = rng(seed ^ 0x2545f491)
    const ep = { xs: [], legal: [], ys: [] }
    const decide = (f, info) => {
      ep.xs.push(Float64Array.from(f))
      ep.legal.push(info.legal.slice())
      const y = rules(f, info)
      ep.ys.push(y)
      const mine = own ? own(f, info) : y
      return mix.chance(beta) ? mine : y
    }
    runAlwaysOn(seed, decide, { ticks })
    return ep
  })
}

/**
 * DAgger with a gradient. Round 0 learns from the rules' own runs; later rounds play with the current policy and let the rules label what it reached.
 * @param {{ seed: number, rules: (f: Float64Array, info: any) => number, rounds?: number, perRound?: number, ticks?: number, steps?: number, lr?: number, smooth?: number, keep?: number, onRound?: (r: number, i: { agreement: number, loss: number, states: number }) => void }} o
 */
export function imitateRules({
  seed,
  rules,
  rounds = 6,
  perRound = 40,
  ticks = 100,
  steps = 120,
  lr = 0.02,
  smooth = 0.08,
  keep = 160,
  onRound,
}) {
  const w = learner2.initWeights(seed)
  const state = learner2.newAdam()
  let data = []
  for (let round = 0; round < rounds; round++) {
    const seeds = Array.from(
      { length: perRound },
      (_, i) => ((seed * 7919 + round * 100003 + i * 2) & 0x7ffffffe) >>> 0,
    )
    data = data.concat(collect(seeds, round === 0 ? null : w, rules, 0.5, ticks)).slice(-keep)
    const info = learner2.adam(w, data, steps, lr, state, smooth)
    onRound?.(round, { ...info, states: data.reduce((n, e) => n + e.xs.length, 0) })
  }
  return w
}

/** The world the trainer plays for the reward: starts from `from` (the imitated weights) when given. */
export function alwaysOnWorld(from) {
  return {
    shape: SHAPE2,
    params: PARAMS2,
    run: (seed, decide, over = {}) => runAlwaysOn(seed, decide, over),
    policy: (w) => policyFrom(w, 0, SHAPE2),
    init: (mean) => {
      if (from) mean.set(from)
    },
    features: FEATURES2,
    actions: ACTIONS,
    safe: A.wait,
    capability: 'harness-control-24x7',
    inputSchema: 'harness-always-on.v1',
    vocab: 'harness-game.actions.v1',
    nullAction: 'wait',
    abstainAction: null,
  }
}
