// Reading the shadow notes (browser-hub/policy-host.js writes them: each cycle note holds the twelve numbers the network saw, its choice, and what the decision model really
// decided). Three questions, none answered by a count of disagreements alone:
//   1. Can every note be replayed? The same weights on the recorded numbers must give the recorded choice.
//   2. Where do the network and the decision model agree, and where not? (their answers compared by kind: act, answer, or hand on)
//   3. What happened after a disagreement? The next cycle's note says whether the step the decision model chose worked.
import { createRunner, decodeWeights, STEP_ACTIONS } from './unified-infer.js'
import { UNIFIED_PACK } from './unified-pack.js'

const NET_KIND = {
  continue: 'act',
  retry: 'act',
  wait: 'act',
  switch: 'act',
  escalate: 'hand on',
  finish: 'answer',
  stop: 'answer',
  defer: 'hand on',
}
const OP_KIND = ['act', 'answer', 'answer', 'act', 'hand on'] // call, answer, ask, plan, defer
const VERSION = Number.parseInt(UNIFIED_PACK.v.slice(0, 8), 16)
const KINDS = ['act', 'answer', 'hand on']

/** How many notes were made with each mapping of the real state (a note from before the field existed is mapping 1). */
function countMaps(shadow) {
  const maps = {}
  for (const r of shadow) maps[r.map ?? 1] = (maps[r.map ?? 1] || 0) + 1
  return maps
}

/** The next cycle of the same run, if there is one within five minutes. */
const nextOf = (cycles, r) => cycles.find((c) => c.t > r.t && c.step === r.step + 1 && c.t - r.t < 300000)

/** Network kind down, decision-model kind across; and, for each time the network would have ended a run the decision model went on with, whether the next cycle shows the step worked. */
function compare(shadow, cycles) {
  const matrix = Object.fromEntries(KINDS.map((a) => [a, Object.fromEntries(KINDS.map((b) => [b, 0]))]))
  // the next cycle says whether the step worked (known), or there is no next cycle yet (unknown)
  const after = { premature: 0, known: 0, worked: 0, unknown: 0 }
  for (const r of shadow) {
    const net = NET_KIND[STEP_ACTIONS[r.net]]
    const op = OP_KIND[r.op]
    if (!op) continue
    matrix[net][op]++
    if (net !== 'answer' || op !== 'act') continue
    after.premature++
    const next = nextOf(cycles, r)
    if (!next) after.unknown++
    else {
      after.known++
      if (next.lastOk === 1) after.worked++
    }
  }
  return { matrix, after }
}

/** @param {any[]} rows the notes (traces/rows.json) */
export function shadowReport(rows) {
  const cycles = rows.filter((r) => r.k === 'cycle').sort((a, b) => a.t - b.t)
  const shadow = cycles.filter((r) => Number.isFinite(r.net) && Number.isFinite(r.s0))
  if (!shadow.length) return { rows: cycles.length, shadow: 0 }
  const runner = createRunner(decodeWeights(UNIFIED_PACK))
  const mine = shadow.filter((r) => r.ver === VERSION)
  const replayed = mine.filter(
    (r) => runner.step(Array.from({ length: 12 }, (_, i) => r[`s${i}`])).best === r.net,
  ).length
  const { matrix, after } = compare(shadow, cycles)
  const known = KINDS.reduce((n, a) => n + KINDS.reduce((m, b) => m + matrix[a][b], 0), 0)
  const agree = KINDS.reduce((n, k) => n + matrix[k][k], 0)
  return {
    rows: cycles.length,
    shadow: shadow.length,
    sameWeights: mine.length,
    maps: countMaps(shadow), // notes made with different mappings are different experiments: counted apart, never read as one agreement figure
    replayed,
    matrix,
    known,
    agreement: known ? agree / known : 0,
    couldSkip: known ? matrix.answer.answer / known : 0, // the network said answer and so did the decision model: that question was not needed
    prematureAnswers: matrix.answer.act, // the network would have ended the run while the decision model went on
    after,
  }
}
