// Gradient training for a tiny recurrent policy of any shape (same flat weight layout as net.js forwardRnn): backpropagation through time on labelled
// episodes {xs, legal, ys}, softmax over the legal operations only, Adam. Label smoothing (`smooth`) spreads a little of each label over the other legal
// operations, so a policy learned from a rule keeps every move within reach of a later search (evolution) instead of burying the moves the rule never makes.
// The outputs may be split into `groups`, each its own softmax with its own legal entries (an operation, a target, an agent); a label of -1 skips a group.
// With `rl` the per-step weight `e.wt[t]` (an advantage, possibly negative) replaces the label's class weight, which turns the same code into a policy gradient.
import { rng } from './rng.js'

const clip = (x) => Math.max(-1, Math.min(1, x))

/** Per-class weights: the rarer a label in the data, the more each example of it counts (square-root balance). */
export const labelsOf = (y, groups) => (Array.isArray(y) ? y : [y, ...Array(groups - 1).fill(-1)])

export function classWeights(eps, nOut) {
  const n = new Float64Array(nOut)
  let total = 0
  for (const e of eps)
    for (const y of e.ys) {
      n[labelsOf(y, 1)[0]]++
      total++
    }
  const w = new Float64Array(nOut)
  let mean = 0
  for (let k = 0; k < nOut; k++) {
    w[k] = n[k] ? 1 / Math.sqrt(n[k] / total) : 0
    mean += w[k] * n[k]
  }
  for (let k = 0; k < nOut; k++) w[k] /= mean / total
  return w
}

/**
 * @param {{ inputs: number, hidden: number, outputs: number, stateless?: boolean }} shape
 * @param {[number, number][]} [groups] the output ranges that are separate softmaxes (default: all outputs are one)
 */
export function makeLearner(shape, groups = [[0, shape.outputs]]) {
  const { inputs: NI, hidden: NH, outputs: NO } = shape
  const recurrent = !shape.stateless // a stateless net ignores its recurrent block (the control for "does memory help")
  const ROW = NI + NH + 1 // one hidden unit: input weights, recurrent weights, bias
  const OUT0 = NH * ROW // where the output block starts
  const params = NH * ROW + NO * (NH + 1)

  /** Small random start, scaled by fan-in. */
  function initWeights(seed) {
    const r = rng(seed)
    const w = new Float64Array(params)
    for (let j = 0; j < NH; j++)
      for (let i = 0; i < NI + NH; i++) w[j * ROW + i] = (r.gauss() * 0.8) / Math.sqrt(NI + NH)
    for (let k = 0; k < NO; k++)
      for (let j = 0; j < NH; j++) w[OUT0 + k * (NH + 1) + j] = (r.gauss() * 0.8) / Math.sqrt(NH)
    return w
  }

  /** The hidden layer for one step: the pre-clip sums and the clipped state. */
  function hiddenStep(w, x, prev) {
    const a = new Float64Array(NH)
    const h = new Float64Array(NH)
    for (let j = 0; j < NH; j++) {
      let s = w[j * ROW + NI + NH]
      for (let i = 0; i < NI; i++) s += w[j * ROW + i] * x[i]
      if (recurrent) for (let i = 0; i < NH; i++) s += w[j * ROW + NI + i] * prev[i]
      a[j] = s
      h[j] = clip(s)
    }
    return { a, h }
  }

  /** The scores of one group's legal entries, written into `logit`; returns the best entry (-1 when none is legal). */
  function scoreGroup(w, h, legal, [lo, hi], logit) {
    let top = -1
    for (let k = lo; k < hi; k++) {
      if (!legal[k]) continue
      let s = w[OUT0 + k * (NH + 1) + NH]
      for (let j = 0; j < NH; j++) s += w[OUT0 + k * (NH + 1) + j] * h[j]
      logit[k] = s
      if (top < 0 || s > logit[top]) top = k
    }
    return top
  }

  /** Softmax within each output group over its legal entries (illegal ones get probability 0), and the best entry of each group. */
  function outputStep(w, h, legal) {
    const logit = new Float64Array(NO).fill(Number.NEGATIVE_INFINITY)
    const p = new Float64Array(NO)
    const best = groups.map((range) => {
      const top = scoreGroup(w, h, legal, range, logit)
      let z = 0
      for (let k = range[0]; k < range[1]; k++) if (legal[k]) z += p[k] = Math.exp(logit[k] - logit[top])
      for (let k = range[0]; k < range[1]; k++) p[k] /= z || 1
      return top
    })
    return { p, best }
  }

  /** One step forward: the new hidden state, its pre-clip sums, and the probabilities over the legal entries of each group. */
  function stepForward(w, x, prev, legal) {
    const { a, h } = hiddenStep(w, x, prev)
    return { a, h, ...outputStep(w, h, legal) }
  }

  /** One step backward: adds this step's gradient to `grad`, returns the gradient to hand to the step before it. `want[g]` is the label of group g (-1: none). */
  function stepBackward(w, e, t, cache, weight, want, smooth, grad, dh) {
    const h = cache.hs[t + 1]
    const prev = cache.hs[t]
    groups.forEach(([lo, hi], g) => {
      if (want[g] < 0) return
      let legalN = 0
      for (let k = lo; k < hi; k++) legalN += +e.legal[t][k]
      for (let k = lo; k < hi; k++) {
        if (!e.legal[t][k]) continue
        const target = (1 - smooth) * +(k === want[g]) + smooth / legalN
        const dz = (cache.ps[t][k] - target) * weight
        grad[OUT0 + k * (NH + 1) + NH] += dz
        for (let j = 0; j < NH; j++) {
          grad[OUT0 + k * (NH + 1) + j] += dz * h[j]
          dh[j] += dz * w[OUT0 + k * (NH + 1) + j]
        }
      }
    })
    const next = new Float64Array(NH)
    for (let j = 0; j < NH; j++) {
      if (Math.abs(cache.as[t][j]) >= 1) continue // the hard clip passes no gradient outside (-1, 1)
      const da = dh[j]
      grad[j * ROW + NI + NH] += da
      for (let i = 0; i < NI; i++) grad[j * ROW + i] += da * e.xs[t][i]
      if (!recurrent) continue
      for (let i = 0; i < NH; i++) {
        grad[j * ROW + NI + i] += da * prev[i]
        next[i] += da * w[j * ROW + NI + i]
      }
    }
    return next
  }

  /** The weight of one step: the label's class weight, or (policy gradient) the step's own advantage. */
  const weightOf = (e, t, want, cw, rl) => (rl ? e.wt[t] : cw[want[0]])

  /** One episode forward: the cached states, the loss, and how often the first group's argmax matched its label. */
  function forwardEpisode(w, e, wants, cw, rl) {
    const cache = { hs: [new Float64Array(NH)], as: [], ps: [] }
    let loss = 0
    let hits = 0
    for (let t = 0; t < e.xs.length; t++) {
      const s = stepForward(w, e.xs[t], cache.hs[t], e.legal[t])
      cache.hs.push(s.h)
      cache.as.push(s.a)
      cache.ps.push(s.p)
      const wt = weightOf(e, t, wants[t], cw, rl)
      for (const y of wants[t]) if (y >= 0) loss -= wt * Math.log(Math.max(s.p[y], 1e-9))
      if (s.best[0] === wants[t][0]) hits++
    }
    return { cache, loss, hits }
  }

  /** Loss and gradient over every episode. Returns the weighted mean loss and the share of states where the first group's argmax == its label. */
  function lossAndGrad(w, eps, cw, grad, smooth = 0, rl = false) {
    grad.fill(0)
    let loss = 0
    let count = 0
    let hits = 0
    for (const e of eps) {
      const wants = e.ys.map((y) => labelsOf(y, groups.length))
      const f = forwardEpisode(w, e, wants, cw, rl)
      loss += f.loss
      hits += f.hits
      count += e.xs.length
      let dh = new Float64Array(NH)
      for (let t = e.xs.length - 1; t >= 0; t--) {
        dh = stepBackward(w, e, t, f.cache, weightOf(e, t, wants[t], cw, rl), wants[t], smooth, grad, dh)
      }
    }
    for (let i = 0; i < grad.length; i++) grad[i] /= count
    return { loss: loss / count, agreement: hits / count }
  }

  const newAdam = () => ({ t: 0, m: new Float64Array(params), v: new Float64Array(params) })

  /** Adam, in place, for `steps` full-batch updates. */
  function adam(w, eps, steps, lr, state, smooth = 0, rl = false) {
    const cw = rl ? null : classWeights(eps, NO)
    const grad = new Float64Array(w.length)
    let last = { loss: 0, agreement: 0 }
    for (let s = 0; s < steps; s++) {
      last = lossAndGrad(w, eps, cw, grad, smooth, rl)
      state.t++
      for (let i = 0; i < w.length; i++) {
        state.m[i] = 0.9 * state.m[i] + 0.1 * grad[i]
        state.v[i] = 0.999 * state.v[i] + 0.001 * grad[i] * grad[i]
        const mh = state.m[i] / (1 - 0.9 ** state.t)
        const vh = state.v[i] / (1 - 0.999 ** state.t)
        w[i] -= (lr * mh) / (Math.sqrt(vh) + 1e-8)
      }
    }
    return last
  }

  return { params, initWeights, lossAndGrad, adam, newAdam }
}
