// The player of the harness game: a small feed-forward network (at most 931 weights, the size of the earlier blind controller) that reads what the REAL harness knows at each step and
// answers with one of the eight step actions. Unlike the blind controller it is not blind on purpose: it is shown System 1's own numbers (how sure the decision model was of its pick,
// of "done", of "stuck"), the last result's words reduced to two flags (it failed; it says the thing will not pass), and the run's counts. It reads no text of the person's request.
import { forward, outputBias, paramCount } from '../net.js'
import { STEP_ACTIONS } from '../unified-infer.js'

const clip = (x) => (Number.isFinite(x) ? Math.max(0, Math.min(1, x)) : 0)
const WILL_NOT_PASS = /no such file|not found|denied|permission|does not exist/i

/** Names of the inputs, in order (a note for whoever reads a weights file). */
export const GAME_INPUTS = [
  ...[
    'progress',
    'errStreak',
    'repeats',
    'changed',
    'delta',
    'latency',
    'limited',
    'toolErr',
    'callsUsed',
    'stepsUsed',
    'idle',
    'evidence',
  ], // the twelve vitals the harness maps (policy-state.js)
  ...['pTop', 'pSecond', 'pDone', 'pStuck', 'pNeeds', 'offered'], // System 1's numbers
  ...['isCall', 'isAnswer', 'isAsk', 'isPlan', 'isDefer'], // what System 1 chose, as a kind
  ...['lastKnown', 'lastOk', 'lastLen', 'willNotPass'], // the last result
  ...['failures', 'calls'], // this run's counts
]
export const GAME_SHAPE = { inputs: GAME_INPUTS.length, hidden: 24, outputs: STEP_ACTIONS.length }
export const GAME_WEIGHTS = paramCount(GAME_SHAPE)

/** The inputs for one step: the twelve vitals the policy host already computes, and what the harness and System 1 show. All in 0..1. */
export function gameFeatures(vitals, { run, d, first }) {
  const c = first ?? d ?? {}
  const last = run.last
  const mine = run.history.slice(run.before)
  const op = d?.op
  return [
    ...vitals,
    clip(c.pTop),
    clip(c.pSecond),
    clip(c.pDone ?? d?.pDone),
    clip(c.pStuck),
    clip(c.pNeeds),
    clip((c.nOffered ?? 0) / 24),
    +(op === 'call'),
    +(op === 'answer'),
    +(op === 'ask'),
    +(op === 'plan'),
    +(op === 'defer'),
    last ? 1 : 0,
    last?.ok ? 1 : 0,
    clip((last?.text?.length ?? 0) / 300),
    WILL_NOT_PASS.test(last?.text ?? '') ? 1 : 0,
    clip(mine.filter((h) => h.gist.includes('-> failed')).length / 4),
    clip(mine.length / 6),
  ]
}

/** The weights of "do what the rules do": every output at rest except `continue`, a lean toward it. Evolution starts here, as the shipped network's lab does. */
export function startWeights(r) {
  const w = new Float64Array(GAME_WEIGHTS)
  for (let i = 0; i < w.length; i++) w[i] = r.gauss() * 0.1
  w[outputBias(GAME_SHAPE, STEP_ACTIONS.indexOf('continue'))] = 1.5 // the first run, which started at 0.5, began far below the rules and had to climb back to them
  return w
}

/** A controller for the game from weights: the best action and its margin over the next best. */
export function policyOf(weights) {
  const out = new Float64Array(GAME_SHAPE.outputs)
  return (vitals, ctx) => {
    forward(GAME_SHAPE, weights, gameFeatures(vitals, ctx), out)
    let best = 0
    for (let i = 1; i < out.length; i++) if (out[i] > out[best]) best = i
    return { best, margin: 1 } // the margin guard of the shipped host is for a network that is unsure; here the game scores the choice itself
  }
}
