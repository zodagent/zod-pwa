// The universal decision envelope (jev.decision.v1). A tiny network never knows what its answer means to the harness: it scores a fixed list of candidates
// and the harness reads that as a choice, a ranking, a retry, a stop. Three output shapes carry every kind of decision: scores over named candidates, one
// scalar, and a confidence that says whether to trust them. The recommendation is not an order: authorize() is where the harness approves or rejects it.
import { forward, paramCount, top } from './net.js'

export const PROTOCOL = 'jev.decision.v1'

/**
 * A portable package: a manifest that says what the model is for (capability, input schema, vocabulary), and the model itself. The runtime loads any
 * package by its manifest, without knowing the network inside.
 */
export function manifestOf(world, weights, extra = {}) {
  const { shape } = world
  return {
    protocol: PROTOCOL,
    capability: world.capability,
    input_schema: world.inputSchema,
    inputs: world.features,
    vocab: world.vocab,
    candidates: world.actions,
    null_candidate: world.nullAction, // "no intervention is needed": a real answer, not a failed prediction
    abstain_candidate: world.abstainAction, // "not sure, hand it on": also a real answer
    abstain_below: 0, // confidence under this abstains too (0: only the abstain candidate does)
    calibration: null, // margin -> chance of being right, fitted on held-out episodes (see calibrate)
    model: {
      type: 'tiny_mlp',
      activation: 'hardclip',
      shape,
      parameters: paramCount(shape),
      weights: Array.from(weights, (v) => Math.fround(v)),
    },
    ...extra,
  }
}

/** Confidence is not the score margin: it is what the margin was observed to be worth on examples the model had not trained on (isotonic, piecewise-linear). */
export function confidenceOf(calibration, margin) {
  if (!calibration) return null
  const { x, y } = calibration
  if (margin <= x[0]) return y[0]
  for (let i = 1; i < x.length; i++) {
    if (margin <= x[i]) return y[i - 1] + ((y[i] - y[i - 1]) * (margin - x[i - 1])) / (x[i] - x[i - 1] || 1)
  }
  return y.at(-1)
}

/**
 * Fit margin -> P(right) from pairs [margin, right]: equal-count bins, then pool adjacent bins until the curve never falls (isotonic).
 * @param {[number, boolean][]} pairs
 */
export function fitCalibration(pairs, bins = 16) {
  if (pairs.length < bins * 4) return null
  const sorted = pairs.toSorted((a, b) => a[0] - b[0])
  const per = Math.ceil(sorted.length / bins)
  const blocks = []
  for (let i = 0; i < sorted.length; i += per) {
    const chunk = sorted.slice(i, i + per)
    blocks.push({
      x: chunk.reduce((s, p) => s + p[0], 0) / chunk.length,
      sum: chunk.reduce((s, p) => s + +p[1], 0),
      n: chunk.length,
    })
  }
  const pooled = []
  for (const b of blocks) {
    pooled.push({ ...b })
    while (pooled.length > 1 && pooled.at(-2).sum / pooled.at(-2).n > pooled.at(-1).sum / pooled.at(-1).n) {
      const hi = pooled.pop()
      const lo = pooled.pop()
      pooled.push({ x: (lo.x * lo.n + hi.x * hi.n) / (lo.n + hi.n), sum: lo.sum + hi.sum, n: lo.n + hi.n })
    }
  }
  return { type: 'isotonic', x: pooled.map((p) => p.x), y: pooled.map((p) => p.sum / p.n) }
}

/** Expected calibration error: how far stated confidence is from how often the model was right, averaged over confidence buckets (0 is perfect). */
export function calibrationError(pairs, bins = 10) {
  const b = Array.from({ length: bins }, () => ({ c: 0, r: 0, n: 0 }))
  for (const [c, right] of pairs) {
    const k = Math.min(bins - 1, Math.floor(c * bins))
    b[k].c += c
    b[k].r += +right
    b[k].n++
  }
  return b.reduce((s, x) => s + (x.n ? Math.abs(x.c - x.r) / pairs.length : 0), 0)
}

/** Load a package: returns a runtime whose decide(features) answers with an envelope. */
export function load(manifest) {
  const problems = check(manifest)
  if (problems.length) throw new Error(`not a ${PROTOCOL} package: ${problems.join('; ')}`)
  const { shape, weights } = manifest.model
  const w = Float64Array.from(weights)
  const out = new Float64Array(shape.outputs)
  const nullIdx = manifest.candidates.indexOf(manifest.null_candidate)
  const abstainIdx = manifest.abstain_candidate ? manifest.candidates.indexOf(manifest.abstain_candidate) : -1
  return {
    manifest,
    /** @param {ArrayLike<number>} features */
    decide(features) {
      const { best, margin } = top(forward(shape, w, features, out))
      const confidence = confidenceOf(manifest.calibration, margin)
      const abstain = best === abstainIdx || (confidence !== null && confidence < manifest.abstain_below)
      return {
        protocol: PROTOCOL,
        capability: manifest.capability,
        vocab: manifest.vocab,
        candidates: manifest.candidates,
        scores: Array.from(out),
        scalar: null,
        margin, // the raw gap between the top two scores: NOT a probability
        confidence, // calibrated chance of being right, or null when this package was never calibrated
        abstain,
        isNull: !abstain && best === nullIdx,
        best,
      }
    },
  }
}

/** Why a manifest cannot be loaded; an empty list means it can. */
export function check(m) {
  const bad = []
  if (m?.protocol !== PROTOCOL) return [`protocol is not ${PROTOCOL}`]
  for (const k of ['capability', 'input_schema', 'vocab'])
    if (!m[k] || typeof m[k] !== 'string') bad.push(`${k} missing`)
  if (!Array.isArray(m.candidates) || !Array.isArray(m.inputs)) return [...bad, 'candidates or inputs missing']
  const s = m.model?.shape
  if (!s || m.model.type !== 'tiny_mlp') return [...bad, 'model is not a tiny_mlp']
  if (s.outputs !== m.candidates.length) bad.push('outputs do not match the candidates')
  if (s.inputs !== m.inputs.length) bad.push('inputs do not match the input schema')
  if (m.model.weights.length !== paramCount(s)) bad.push('weights do not fit the shape')
  if (m.null_candidate && !m.candidates.includes(m.null_candidate)) bad.push('null candidate is not in the vocabulary')
  if (m.abstain_candidate && !m.candidates.includes(m.abstain_candidate))
    bad.push('abstain candidate is not in the vocabulary')
  return bad
}

/** Any package must answer a well-formed envelope on awkward inputs too: zeros, extremes, and the middle. */
export function conforms(manifest) {
  const rt = load(manifest)
  const n = manifest.inputs.length
  for (const v of [0, 1, -1, 5, 0.5]) {
    const e = rt.decide(Array(n).fill(v))
    if (e.scores.length !== manifest.candidates.length || !e.scores.every(Number.isFinite))
      return `scores are not finite for inputs of ${v}`
    if (e.confidence !== null && !(e.confidence >= 0 && e.confidence <= 1)) return 'confidence is not between 0 and 1'
  }
  return null
}

// ---- views: one envelope, read as different kinds of decision -------------------------------------------------------------------------------------

/** Choice and classification: the best candidate, or null if the model abstained. */
export const choice = (e) => (e.abstain ? null : e.candidates[e.best])
/** Ranking: every candidate, best first. */
export const ranking = (e) =>
  e.candidates.map((c, i) => ({ candidate: c, score: e.scores[i] })).sort((a, b) => b.score - a.score)
/** Selection: the candidates scoring above `min`, at most `k`. */
export const selection = (e, { k = e.candidates.length, min = 0 } = {}) =>
  ranking(e)
    .filter((r) => r.score > min)
    .slice(0, k)
    .map((r) => r.candidate)

/**
 * Authority stays with the harness: a recommendation is carried out only if the harness allows that action here and no veto objects.
 * An abstention is never an action: it is a request for the decision model.
 * @param {ReturnType<ReturnType<typeof load>['decide']>} e
 * @param {{ allowed?: Set<string>, vetoes?: ((action: string, e: object) => string | null)[] }} rules
 */
export function authorize(e, { allowed, vetoes = [] } = {}) {
  if (e.abstain) return { approved: false, action: null, reason: 'abstained: ask the decision model', delegate: true }
  const action = e.candidates[e.best]
  if (allowed && !allowed.has(action)) return { approved: false, action, reason: 'not allowed here', delegate: false }
  for (const v of vetoes) {
    const why = v(action, e)
    if (why) return { approved: false, action, reason: why, delegate: false }
  }
  return { approved: true, action, reason: null, delegate: false }
}
