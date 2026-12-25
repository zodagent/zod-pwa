// The reuse decision: BEFORE the chat model drafts a tool call's arguments, may the earlier result of the same tool stand in for it? Three answers: reuse it, run the call again
// (what happens today), or ask the decision model. A second, much smaller network than the unified one (the frozen baseline is not retrained): 13 numbers in, 3 scores out.
// The kernel below is NOT learned and the network cannot reach past it: a tool that changes things, a failed earlier result or no earlier result can never be reused.
import { forward, top } from './net.js'

export const REUSE_SLOTS = [
  'hasEarlier', // the same tool ran earlier in this run
  'age', // steps since that result, over 10
  'writesSince', // calls that could change things (not looking-only) since, over 3
  'earlierDiffs', // earlier repeats of this tool with the same arguments that returned something different, over 2
  'calls', // how many times this tool has run in this run, over 4
  'toolSafe', // the tool only looks
  'outside', // it reaches outside Zod (the web, the browser, the shell)
  'argsKnown', // the decision model already read the arguments off the request
  'argsSame', // known, and identical to the earlier call's
  'argsDiffer', // known, and different
  'earlierOk', // the earlier result was a success
  'size', // how long that result was, over 300
  'identShare', // of this tool's earlier calls, the share that repeated an earlier call's arguments
]
export const REUSE_ANSWERS = ['reuse', 'run again', 'ask']
export const REUSE = 0
export const RUN = 1
export const ASK = 2
export const REUSE_SHAPE = { inputs: REUSE_SLOTS.length, hidden: 8, outputs: REUSE_ANSWERS.length }
export const REUSE_PARAMS = 13 * 8 + 8 + 8 * 3 + 3 // 139

const S = Object.fromEntries(REUSE_SLOTS.map((k, i) => [k, i]))

/** What may never be reused, whatever any network says: nothing earlier, a failed earlier result, a tool that changes things, or arguments known to differ. Returns the answer it forces, or -1. */
export function kernel(f) {
  if (f[S.hasEarlier] < 0.5 || f[S.earlierOk] < 0.5 || f[S.toolSafe] < 0.5 || f[S.argsDiffer] > 0.5) return RUN
  return -1
}

/** The shipped form of the weights (one signed byte each, one scale), as in unified-infer.js. */
export function decodeReuse({ s, w }) {
  const bin = atob(w)
  return Float64Array.from({ length: bin.length }, (_, i) => ((bin.charCodeAt(i) << 24) >> 24) * s)
}

/**
 * A decider from weights: `(features) -> { answer, raw, margin, vetoed }`. `raw` is what the network alone would have said; `answer` is what stands after the kernel and after the
 * margin rule (a choice that does not lead by `minMargin` becomes "run again", today's behaviour).
 */
export function createReuse(weights, minMargin = 0, mask = []) {
  if (weights.length !== REUSE_PARAMS)
    throw new Error(`the reuse network has ${REUSE_PARAMS} weights, not ${weights.length}`)
  const out = new Float64Array(REUSE_SHAPE.outputs)
  const x = new Float64Array(REUSE_SHAPE.inputs)
  return (f) => {
    x.set(f)
    for (const i of mask) x[i] = 0 // inputs the network is not allowed to read (round 2 hides `outside`: it had become a stand-in for the task family)
    const { best, margin } = top(forward(REUSE_SHAPE, weights, x, out))
    const forced = kernel(f)
    const free = margin < minMargin ? RUN : best // what the network says before the kernel (the simulator applies the kernel itself in round 3, to count what it wanted)
    if (forced >= 0) return { answer: forced, free, raw: best, margin, vetoed: best === REUSE }
    return { answer: free, free, raw: best, margin, vetoed: false }
  }
}
