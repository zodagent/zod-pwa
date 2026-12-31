// The actions on a message (copy, good, bad, reply, edit) as a notch: a tab that hangs from the lower edge of the message, the same colour and the same
// surface as the message, with soft curves where it meets the edge, like the notches of the title and the message box. The icons sit in it, dim until
// the pointer is near, each lighting when it is under the pointer.

import { H_, st } from './appState.js'
import { mw, rect, text } from './drawPrimitives.js'
import { hit, icon } from './hitRegions.js'

const H = 30
const LABEL = {
  copy: 'Copy',
  check: 'Copied',
  up: 'Good',
  down: 'Bad',
  reply: 'Reply',
  layers: 'Context',
  list: 'Payload',
  pencil: 'Edit',
}
// each action has its own tone: lit under the pointer, and kept when it is on (the colours follow the theme: green is the theme's "done", red its "problem", ...)
const TONE = {
  copy: '#e8b84a',
  check: '#4ec27a',
  up: '#4ec27a',
  down: '#e5534b',
  reply: '#4f86e8',
  layers: '#c084fc',
  list: '#4f86e8',
  pencil: '#e8b84a',
}
const slotW = (ic, gap = 18) => 15 + 6 + mw(LABEL[ic] || '', 12, 500) + gap

/** How wide the actions are with their words (so a bubble can be made wide enough for them). */
export const actionsWidth = (ics) => ics.reduce((n, ic) => n + slotW(ic), 0) + 4

/**
 * @param {number} x left edge of the actions (their right edge with align 'r')
 * @param {number} y the lower edge of the message they sit under (or the top of their row when they are inside it)
 * @param {{ ic: string, id: string, fn: (x: number, y: number) => void, on?: boolean }[]} items
 * @param {{ near?: boolean, align?: 'l' | 'r', color?: string, inside?: boolean, room?: number }} [o] inside: the message's own ground carries them; room: the width they have (they move closer, then lose their words, to fit it)
 * @returns {number} their width
 */
export function msgNotch(x, y, items, { near = false, align = 'l', color = '#1d1c1b', inside = false, room = 0 } = {}) {
  const full = actionsWidth(items.map((i) => i.ic)),
    over = room ? Math.max(0, full - 22 - room) : 0, // (the last one needs no gap after it)
    gap = 18 - Math.ceil(over / Math.max(1, items.length - 1)),
    bare = gap < 8, // too narrow for the words: the icons alone
    w = bare ? items.length * 34 : full - (18 - gap) * items.length
  const nx = align === 'r' ? x - w : x
  const live = near || items.some((i) => H_(i.id))
  // plain icons with a word each, on the message's own ground: faint until the pointer is near, in its own colour under the pointer and when on
  const cy = y + H / 2 - 1
  if (!inside) rect(nx, y - 1, w, H, color, { r: 6 })
  let cx = nx // the first icon's left edge is the message text's left edge
  items.forEach((it) => {
    const hv = H_(it.id),
      lab = bare ? '' : LABEL[it.ic] || '',
      sw = bare ? 34 : slotW(it.ic, gap),
      tone = TONE[it.ic] || '#e8b84a',
      col = it.on || hv ? tone : live ? '#c9c7c1' : '#a3a19b'
    icon(it.ic, cx + 7.5, cy, 15, col, 1.5, !!it.on)
    text(lab, cx + 20, cy, { size: 12, weight: 500, color: col, nb: 1 })
    hit(cx - 6, cy - 13, sw, 26, it.id, () => it.fn(cx + 7, cy))
    cx += sw
  })
  return w
}

/** What the empty message box says: how long the agent has been working while it works, who you are writing to, or the usual invitation. */
export function composerHint() {
  st.busyAt = st.busy ? st.busyAt || performance.now() : 0
  if (st.pick?.search) return st.pick.ph || 'Search…'
  if (st.busy) return `Working…  ${Math.floor((performance.now() - st.busyAt) / 1000)}s`
  return 'Message Zod'
}
