// Replaying real notes. The notes the hub keeps (browser-hub/traces.js) hold, for each cycle of the agent loop, what the harness knew before it asked the decision
// model and what the decision model then decided. That is enough to ask, offline and with no change to the app: how often could a cheap local gate have said
// "this is the end, answer now" without the question, and how often would it have been wrong? Each row says directly whether the decision model answered, so the
// gate is fitted to that (supervised), its skip threshold is tuned on separate rows, and the verdict is read on the newest rows that nothing was fitted or tuned on.
import { manifestOf } from './decision.js'
import { forward } from './net.js'
import { rng, subSeed } from './rng.js'

const ASK_OR_SKIP = ['ask', 'skip'] // ask the decision model as today, or skip the question and answer now
export const REPLAY_FEATURES = [
  'step',
  'done',
  'lastOk',
  'lastBad',
  'lastNone',
  'lastLen',
  'outside',
  'repeats',
  'auto',
  'recalled',
  'depth',
]
const SHAPE = { inputs: REPLAY_FEATURES.length, hidden: 6, outputs: 2 }
const MIN_CYCLES = 300
const WRONG_SKIP = 10 // an answer given too early costs ten questions: the run is cut short
const MAX_WRONG_SHARE = 0.02 // of the cycles it skips, at most this many may have needed the question
const ASK = 0
const SKIP = 1
const OP_ANSWER = 1
const clip = (x) => Math.max(0, Math.min(1, x))

/** The harness's state before the decision, as the gate sees it (the same rows that were noted). */
export const vectorOf = (r) => [
  clip(r.step / 20),
  clip(r.done / 20),
  r.lastOk === 1 ? 1 : 0,
  r.lastOk === 0 ? 1 : 0,
  r.lastOk === -1 ? 1 : 0,
  clip(r.lastLen / 300),
  r.outside ? 1 : 0,
  clip(r.repeats / 4),
  r.auto ? 1 : 0,
  r.recalled ? 1 : 0,
  clip(r.depth / 3),
]

/** Cycle rows in the order they happened, as { f, answer } (did the decision model decide to answer?). */
export function datasetOf(rows) {
  return rows
    .filter((r) => r.k === 'cycle' && Number.isFinite(r.op))
    .sort((a, b) => a.t - b.t)
    .map((r) => ({ f: vectorOf(r), answer: r.op === OP_ANSWER }))
}

/** Oldest 60% to fit on, the next 20% to tune on, the newest 20% kept apart for the last check. */
export function split(data) {
  const a = Math.floor(data.length * 0.6)
  const b = Math.floor(data.length * 0.8)
  return { train: data.slice(0, a), val: data.slice(a, b), hold: data.slice(b) }
}

/** Every row decided once: the totals, per cycle. */
export function judge(rows, decide) {
  let cost = 0
  let skips = 0
  let wrong = 0
  for (const d of rows) {
    if (decide(d.f) === ASK) cost += 1
    else {
      skips++
      if (!d.answer) {
        wrong++
        cost += WRONG_SKIP
      }
    }
  }
  const n = Math.max(1, rows.length)
  return { cost: cost / n, skipRate: skips / n, wrongSkipRate: skips ? wrong / skips : 0, rows: rows.length }
}

/** Today: the loop already ends a run after the same result four times; as a gate that is "skip once repeats reaches 4". */
const today = (f) => (f[7] >= 1 ? SKIP : ASK)
const alwaysAsk = () => ASK

const { inputs: NI, hidden: NH, outputs: NO } = SHAPE
const O_START = NI * NH + NH

/** The hidden layer for one row: the sums before clipping (`pre`) and after (`h`). */
function hiddenPass(w, f, pre, h) {
  for (let j = 0; j < NH; j++) {
    let a = w[j * (NI + 1) + NI]
    for (let i = 0; i < NI; i++) a += w[j * (NI + 1) + i] * f[i]
    pre[j] = a
    h[j] = Math.max(-1, Math.min(1, a))
  }
}

/** The two outputs against what they should say; the output weights take their step, and `dh` collects what each hidden unit contributed to the error. */
function outputStep(w, h, answer, lr, dh) {
  dh.fill(0)
  for (let k = 0; k < NO; k++) {
    const base = O_START + k * (NH + 1)
    let o = w[base + NH]
    for (let j = 0; j < NH; j++) o += w[base + j] * h[j]
    const d = o - (k === SKIP ? +answer : +!answer)
    for (let j = 0; j < NH; j++) {
      dh[j] += d * w[base + j]
      w[base + j] -= lr * d * h[j]
    }
    w[base + NH] -= lr * d
  }
}

/** The hidden weights take their step; a unit that was clipped passes no error back. */
function hiddenStep(w, f, pre, dh, lr) {
  for (let j = 0; j < NH; j++) {
    if (Math.abs(pre[j]) >= 1) continue
    for (let i = 0; i < NI; i++) w[j * (NI + 1) + i] -= lr * dh[j] * f[i]
    w[j * (NI + 1) + NI] -= lr * dh[j]
  }
}

/** Fit the network to "will the decision model answer?" (squared error on the two outputs, plain gradient steps, hard-clipped hidden units). */
function fit(rows, seed, epochs = 120, lr = 0.05) {
  const r = rng(seed)
  const w = Float64Array.from({ length: NI * NH + NH + NH * NO + NO }, () => r.gauss() * 0.3)
  const order = rows.map((_, i) => i)
  const [h, pre, dh] = [new Float64Array(NH), new Float64Array(NH), new Float64Array(NH)]
  for (let e = 0; e < epochs; e++) {
    for (let i = order.length - 1; i > 0; i--) {
      const j = r.int(i + 1)
      ;[order[i], order[j]] = [order[j], order[i]]
    }
    for (const idx of order) {
      const { f, answer } = rows[idx]
      hiddenPass(w, f, pre, h)
      outputStep(w, h, answer, lr, dh)
      hiddenStep(w, f, pre, dh, lr)
    }
  }
  return w
}

/** A gate from fitted weights: skip only when the network's "answer" score beats its "ask" score by more than `margin`. */
function gateOf(weights, margin) {
  const out = new Float64Array(2)
  return (f) => {
    forward(SHAPE, weights, f, out)
    return out[SKIP] - out[ASK] > margin ? SKIP : ASK
  }
}

const MARGINS = [0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, Number.POSITIVE_INFINITY]

/** The margin that costs least on the tuning rows while skipping wrongly on at most 2% of the skips (never skipping is always allowed). */
function tune(weights, rows) {
  let best = { margin: Number.POSITIVE_INFINITY, cost: judge(rows, alwaysAsk).cost }
  for (const margin of MARGINS) {
    const j = judge(rows, gateOf(weights, margin))
    if (j.wrongSkipRate <= MAX_WRONG_SHARE && j.cost < best.cost) best = { margin, cost: j.cost }
  }
  return best
}

/**
 * @param {any[]} rows the notes (traces/rows.json)
 * @param {{ runs?: number, seed?: number, epochs?: number }} [o]
 */
export function replay(rows, { runs = 8, seed = 1, epochs } = {}) {
  const data = datasetOf(rows)
  if (data.length < MIN_CYCLES) return { enough: false, cycles: data.length, need: MIN_CYCLES }
  const pool = split(data)
  // several fits from different starts: the one that does best on the tuning rows is kept, never the one that did best on the newest
  let pick = null
  for (let i = 0; i < runs; i++) {
    const weights = fit(pool.train, subSeed(seed, i), epochs)
    const t = tune(weights, pool.val)
    if (!pick || t.cost < pick.cost) pick = { weights, ...t }
  }
  const learned = gateOf(pick.weights, pick.margin)
  const newest = {
    'always ask': judge(pool.hold, alwaysAsk),
    'today (same result 4 times)': judge(pool.hold, today),
    'learned gate': judge(pool.hold, learned),
  }
  const g = newest['learned gate']
  const reasons = []
  if (g.skipRate === 0) reasons.push('it never skips a question')
  if (g.cost >= newest['today (same result 4 times)'].cost)
    reasons.push('on the newest rows it does not beat what the loop does today')
  if (g.cost >= newest['always ask'].cost) reasons.push('on the newest rows it saves nothing over always asking')
  if (g.wrongSkipRate > MAX_WRONG_SHARE)
    reasons.push(
      `it answers too early on ${(g.wrongSkipRate * 100).toFixed(1)}% of the cycles it skips (the limit is 2%)`,
    )
  const world = {
    shape: SHAPE,
    features: REPLAY_FEATURES,
    actions: ASK_OR_SKIP,
    capability: 'decision-gate',
    inputSchema: 'cycle.v1',
    vocab: 'gate.skip.v1',
    nullAction: 'ask',
    abstainAction: null,
  }
  return {
    enough: true,
    cycles: data.length,
    answerShare: data.filter((d) => d.answer).length / data.length,
    split: { train: pool.train.length, pick: pool.val.length, newest: pool.hold.length },
    newest,
    callsSaved: g.skipRate,
    margin: pick.margin,
    verdict: { ship: reasons.length === 0, reasons },
    package: manifestOf(world, pick.weights, { skip_margin: Number.isFinite(pick.margin) ? pick.margin : null }),
  }
}
