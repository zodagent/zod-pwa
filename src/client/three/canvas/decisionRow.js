// Zod's own decisions in the tool panel, told apart from the calls the model makes by a quiet text colour on the label (System 1, the decision model: violet; System 2, the chat model: amber; System 3, the small network on this device: teal),
// and an open row that says WHO decided, WHAT it chose, with what odds, and how long it took.

import { decisionHead, parseDecision, sourceOf } from './decisionParse.js'

export { decisionHead }

import { mw } from './drawPrimitives.js'
import { V } from './shared.js'
import { wrap } from './uiControls.js'

/** One muted hue for each source, used only on the row's label (no band, no bar), so a row says whose work it is: the decision model (violet), the local network (teal), the chat model (amber). */
export const SRC = { decision: '#a79fe0', local: '#6fc3b8', chat: '#d1ac62', zod: '#8c8a84', tool: '#8c8a84' }
/** The same hues, deepened for the light page (a saturated colour is kept as it is in light mode, so a pastel would be unreadable there). */
const SRC_LIGHT = { decision: '#5a4fc0', local: '#1f7a70', chat: '#8a5f08', zod: '#a3a19b', tool: '#a3a19b' }
/** A source's hue for the theme in use. */
export const srcInk = (src) => (V.THEME === 'dark' ? SRC : SRC_LIGHT)[src]
export const LABEL = { decision: 'System 1', local: 'Zod System 3', chat: 'System 2', tool: 'Tools' }
/** The colour of a row's label: its source's hue for Zod's own rows, grey for a tool call. */
export const verbColor = (tv) => (tv.kind === 'decision' ? srcInk(tv.src) || srcInk('decision') : '#a3a19b')

/** The open body of a decision row, in the shape of the other rows' labelled fields: { rows: [{ k, lines }], kw, h }. */
export function decisionBody(a, w) {
  const pairs = parseDecision(a.decision, sourceOf(a), a)
  const kw = Math.max(...pairs.map(([k]) => mw(k, 12.5))) + 16
  const rows = pairs.map(([k, v]) => ({ k, lines: wrap(String(v), w - kw, 13) }))
  return { rows, kw, h: rows.reduce((t, q) => t + q.lines.length * 18 + 6, 0) }
}
