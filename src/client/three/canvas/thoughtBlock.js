// The model's thinking, shown in the chat. While it thinks (no words yet) the last few lines are shown under "Thinking"; once it has answered,
// a quiet "Thought" line opens the whole thing. Quiet on purpose: it is the model's working, not the answer.

import { dirty, H_, st } from './appState.js'
import { text } from './drawPrimitives.js'
import { hit, icon } from './hitRegions.js'
import { V } from './shared.js'
import { wrap } from './uiControls.js'

const LINE = 17

/** While it is still thinking: the tail of the thought, up to 4 lines, at (X, y). Returns the height used. */
export function thoughtTail(m, X, y) {
  if (!m?.thought) return 0
  const lines = wrap(m.thought.replace(/\s+/g, ' ').trim(), V.TW - 30, 12.5).slice(-4)
  lines.forEach((l, i) => {
    text(l, X + 24, y + i * LINE, { size: 12.5, color: '#6f6d68' })
  })
  return lines.length * LINE + 6
}

/** After it answered: "Thought" with a chevron; open, the whole thought (up to 24 lines). Returns the y below it. */
export function thoughtLine(m, X, c) {
  if (!m?.thought) return c
  const id = `th${m.mid || m.ts}`,
    open = m.thoughtOpen != null ? !!m.thoughtOpen : st.settings.expandSections !== false // the setting opens it; a click still flips it
  icon(open ? 'chevD' : 'chevR', X + 8, c, 11, H_(id) ? '#d3d1cb' : '#8c8a84', 1.6)
  text('Thought', X + 24, c, { size: 12.5, color: H_(id) ? '#d3d1cb' : '#8c8a84' })
  hit(X, c - 11, 110, 22, id, () => {
    m.thoughtOpen = !open
    dirty()
  })
  c += 24
  if (open) {
    const lines = wrap(m.thought.replace(/\s+/g, ' ').trim(), V.TW - 30, 12.5).slice(0, 24)
    lines.forEach((l, i) => {
      text(l, X + 24, c + i * LINE, { size: 12.5, color: '#8c8a84' })
    })
    c += lines.length * LINE + 8
  }
  return c
}
