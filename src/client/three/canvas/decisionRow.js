// Zod's own decisions in the tool panel, told apart from the calls the model makes by a quiet text colour on the label (violet: the decision model, teal: the small network on this device),
// and an open row that says WHO decided, WHAT it chose, with what odds, and how long it took.

import { decisionHead, parseDecision } from './decisionParse.js'

export { decisionHead }

import { mw } from './drawPrimitives.js'
import { wrap } from './uiControls.js'

export const ZOD = '#9d97c9' // a quiet violet for the decision model (an API)
/** The colour of a row's verb: violet for Zod's own decisions, grey for a tool call. */
export const verbColor = (tv) => (tv.kind === 'decision' ? (tv.local ? LOCAL : ZOD) : '#8c8a84')
export const LOCAL = '#7fb5ad' // a quiet teal for the small network on this device
/** The open body of a decision row, in the shape of the other rows' labelled fields: { rows: [{ k, lines }], kw, h }. */
export function decisionBody(a, w) {
  const pairs = parseDecision(a.decision)
  const kw = Math.max(...pairs.map(([k]) => mw(k, 12.5))) + 16
  const rows = pairs.map(([k, v]) => ({ k, lines: wrap(String(v), w - kw, 13) }))
  return { rows, kw, h: rows.reduce((t, q) => t + q.lines.length * 18 + 6, 0) }
}
