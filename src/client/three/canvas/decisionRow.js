// Zod's own decisions in the tool panel, told apart from the calls the model makes by a quiet text colour on the label (System 1, the decision model: violet; System 2, the chat model: amber; System 3, the small network on this device: teal),
// and an open row that says WHO decided, WHAT it chose, with what odds, and how long it took.

import { decisionHead, parseDecision, sourceOf } from './decisionParse.js'

export { decisionHead }

import { mw, rect } from './drawPrimitives.js'
import { wrap } from './uiControls.js'

/** One muted hue for each source, so a row says at a glance whose work it is: the decision model (violet), the local network (teal), the chat model (amber). */
export const SRC = { decision: '#a79fe0', local: '#6fc3b8', chat: '#d1ac62', zod: '#8c8a84', tool: '#8c8a84' }
export const LABEL = { decision: 'Zod System 1', local: 'Zod System 3', chat: 'Zod System 2', tool: 'Tools' }
/** The colour of a row's label: its source's hue for Zod's own rows, grey for a tool call. */
export const verbColor = (tv) => (tv.kind === 'decision' ? SRC[tv.src] || SRC.decision : '#8c8a84')

/** A faint tint and a thin bar at the left of a decision, local or chat row: the hue says whose work it is, quietly. */
export function drawBand(X, y, W, RH, tv) {
  if (tv.kind !== 'decision' || tv.src === 'zod') return
  rect(X + 1, y + 1, W - 2, RH - 2, SRC[tv.src], { opacity: 0.07 })
  rect(X + 1, y + 5, 2, RH - 10, SRC[tv.src], { opacity: 0.6 })
}
/** The open body of a decision row, in the shape of the other rows' labelled fields: { rows: [{ k, lines }], kw, h }. */
export function decisionBody(a, w) {
  const pairs = parseDecision(a.decision, sourceOf(a))
  const kw = Math.max(...pairs.map(([k]) => mw(k, 12.5))) + 16
  const rows = pairs.map(([k, v]) => ({ k, lines: wrap(String(v), w - kw, 13) }))
  return { rows, kw, h: rows.reduce((t, q) => t + q.lines.length * 18 + 6, 0) }
}
