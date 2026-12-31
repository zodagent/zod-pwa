// The headline over a reply's tool calls, and how the reply itself stands.

import { H_ } from './appState.js'
import { mw, text } from './drawPrimitives.js'
import { headlineBits } from './toolPanel.js'

/** The word at the right of a reply's header: "failed" when the reply itself did (the model gave no answer). A step that failed is said by its own line and row, not here.
 *  Returns the room it took, so the model's name can sit next to it. */
export function replyStatus(m, right, y) {
  if (!m.error) return 0
  text('failed', right, y, { size: 11.5, color: '#e5857d', align: 'r' })
  return mw('failed', 11.5) + 12
}

/** Words cut with "…" so they are no wider than `max`. */
export function fitWords(s, max, size) {
  if (mw(s, size) <= max) return s
  let lo = 0,
    hi = s.length
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2)
    if (mw(`${s.slice(0, mid)}…`, size) <= max) lo = mid
    else hi = mid - 1
  }
  return `${s.slice(0, lo).trimEnd()}…`
}

/** Draws the headline of a set of calls on one line no wider than `max`: what was done (a long command is cut; its row, opened, has all of it), then "failed" in red, then the time.
 *  `n`: how many steps an old chat had that kept only their count. Returns its width. */
export function headline(list, x, y, max, id, n = 0) {
  const { main, bad, time } = list.length
      ? headlineBits(list)
      : { main: `Used ${n} ${n === 1 ? 'tool' : 'tools'}`, bad: '', time: '' },
    size = 12.5,
    quiet = H_(id) ? '#d3d1cb' : '#8c8a84',
    dot = '  ·  ',
    tail = [bad, time].filter(Boolean).map((t) => dot + t)
  const room = max - tail.reduce((w, t) => w + mw(t, size), 0),
    said = fitWords(main, room, size)
  let px = x + text(said, x, y, { size, color: quiet })
  if (bad) {
    px += text(dot, px, y, { size, color: quiet, raw: 1 })
    px += text(bad, px, y, { size, color: '#e5857d' })
  }
  if (time) px += text(dot + time, px, y, { size, color: quiet, raw: 1 })
  return px - x
}
