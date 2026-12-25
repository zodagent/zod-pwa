// A tiny feed-forward network with no libraries: in -> hidden -> out, a hard-clipped activation (no exp or tanh, so every engine computes the same
// bits). All weights live in one flat Float64Array (the "genome"), which is also what gets trained, saved and loaded.
/** @typedef {{ inputs: number, hidden: number, outputs: number }} Shape */

/** @param {Shape} s */
export const paramCount = (s) => s.inputs * s.hidden + s.hidden + s.hidden * s.outputs + s.outputs

/** Where output k's bias sits in the flat weights: each output stores its hidden weights, then its bias. */
export const outputBias = (s, k) => s.inputs * s.hidden + s.hidden + k * (s.hidden + 1) + s.hidden

const clip = (x) => Math.max(-1, Math.min(1, x))

/**
 * @param {Shape} s
 * @param {ArrayLike<number>} w the flat weights
 * @param {ArrayLike<number>} x the inputs
 * @param {Float64Array} [out] reuse this array for the scores
 */
export function forward(s, w, x, out = new Float64Array(s.outputs)) {
  const { inputs, hidden, outputs } = s
  const h = new Float64Array(hidden)
  let p = 0
  for (let j = 0; j < hidden; j++) {
    let a = 0
    for (let i = 0; i < inputs; i++) a += w[p++] * x[i]
    h[j] = clip(a + w[p++])
  }
  for (let k = 0; k < outputs; k++) {
    let a = 0
    for (let j = 0; j < hidden; j++) a += w[p++] * h[j]
    out[k] = a + w[p++]
  }
  return out
}

/** The best output, and by how much it beats the second one (the network's own confidence). */
export function top(scores) {
  let best = 0
  for (let i = 1; i < scores.length; i++) if (scores[i] > scores[best]) best = i
  let second = Number.NEGATIVE_INFINITY
  for (let i = 0; i < scores.length; i++) if (i !== best && scores[i] > second) second = scores[i]
  return { best, margin: scores[best] - second }
}
