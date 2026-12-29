// The player of the session game: a small feed-forward network (at most 931 weights) with ten actions, the eight step actions and the two that remove requests (`replay`, asked before
// the decision model is; `render`, asked when it has chosen to answer). It reads the real harness state, System 1's numbers when there are any, and what the habit store knows about this request.

import { renderOf } from '../../browser-hub/levers.js'
import { forward, outputBias, paramCount } from '../net.js'
import { STEP_ACTIONS } from '../unified-infer.js'
import { gameFeatures } from './policy.js'

const clip = (x) => (Number.isFinite(x) ? Math.max(0, Math.min(1, x)) : 0)
export const SESSION_ACTIONS = [...STEP_ACTIONS, 'replay', 'render']
const EXTRA = ['pre', 'habitKnown', 'habitSeen', 'habitDist', 'habitNext', 'replays', 'renderable', 'renderLen']
export const SESSION_SHAPE = { inputs: 29 + EXTRA.length, hidden: 19, outputs: SESSION_ACTIONS.length }
export const SESSION_WEIGHTS = paramCount(SESSION_SHAPE)

/** The inputs for one step: the twelve vitals, the real harness's and System 1's numbers (zeros before the decision model has been asked), and the habit and render facts. */
export function sessionFeatures(vitals, ctx) {
  const pre = ctx.phase === 'pre'
  // vital 5 is the provider's request time, measured on the wall clock: in a game it only carries machine load, and a rounding step of it would make a game depend on timing. Zeroed here.
  const steady = vitals.map((v, i) => (i === 5 ? 0 : v))
  const base = gameFeatures(steady, { run: ctx.run, d: pre ? null : ctx.d, first: pre ? null : ctx.first })
  const habit = ctx.habit ?? ctx.run.ledger?.habitNow ?? null
  const text = pre ? null : renderOf(ctx.run)
  return [
    ...base,
    +pre,
    habit ? 1 : 0,
    clip((habit?.n ?? 0) / 5),
    clip((habit?.dist ?? 0) / 3),
    ctx.next ? 1 : 0,
    clip((ctx.run.ledger?.replays ?? 0) / 4),
    text ? 1 : 0,
    clip((text?.length ?? 0) / 600),
  ]
}

export function startSessionWeights(r) {
  const w = new Float64Array(SESSION_WEIGHTS)
  for (let i = 0; i < w.length; i++) w[i] = r.gauss() * 0.1
  w[outputBias(SESSION_SHAPE, 0)] = 1.5 // `continue`: the start behaves as the rules do
  return w
}

/** A controller for the session game from weights. */
export function sessionPolicyOf(weights) {
  const out = new Float64Array(SESSION_SHAPE.outputs)
  return (vitals, ctx) => {
    forward(SESSION_SHAPE, weights, sessionFeatures(vitals, ctx), out)
    let best = 0
    for (let i = 1; i < out.length; i++) if (out[i] > out[best]) best = i
    return { best, act: SESSION_ACTIONS[best], margin: 1 }
  }
}
