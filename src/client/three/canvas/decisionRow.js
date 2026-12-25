// Zod's own decisions in the tool panel, told apart from the calls the model makes: a violet "Zod ..." label and band, a diamond for a mark, and an open row that says
// WHO decided (the decision model, or the harness), WHAT it chose, with what odds, and how long it took: a decision has no input and output of its own.

import { decisionHead, parseDecision } from './decisionParse.js'

export { decisionHead }

import { mw, rect } from './drawPrimitives.js'
import { wrap } from './uiControls.js'

export const ZOD = '#a99bff'
/** The colour of a row's verb: violet for Zod's own decisions, grey for a tool call. */
export const verbColor = (kind) => (kind === 'decision' ? ZOD : '#8c8a84')
const BAND = '#1b1930'
/** The open body of a decision row, in the shape of the other rows' labelled fields: { rows: [{ k, lines }], kw, h }. */
export function decisionBody(a, w) {
  const pairs = parseDecision(a.decision)
  const kw = Math.max(...pairs.map(([k]) => mw(k, 12.5))) + 16
  const rows = pairs.map(([k, v]) => ({ k, lines: wrap(String(v), w - kw, 13) }))
  return { rows, kw, h: rows.reduce((t, q) => t + q.lines.length * 18 + 6, 0) }
}

/** The band behind a Zod decision's row: a violet tint and a bar at the left. Nothing is drawn for any other row. */
export function drawBand(X, y, W, RH, kind) {
  if (kind !== 'decision') return
  rect(X + 1, y + 1, W - 2, RH - 2, BAND)
  rect(X + 1, y + 5, 3, RH - 10, ZOD)
}
