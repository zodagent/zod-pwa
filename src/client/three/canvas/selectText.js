// Selecting text that is only drawn: chat messages, labels, code. Every piece of text drawn this frame is noted (drawPrimitives.js noteText); a drag over
// them selects, a double click picks a word, a triple click a line, Ctrl+A everything on screen, Ctrl+C copies it. A selection is kept as
// "the nth piece with this text, and a character in it", so it stays on its text when the chat scrolls.

import { dirty, st } from './appState.js'
import { rect, TR } from './drawPrimitives.js'
import { V } from './shared.js'
import { wordAt } from './textOps.js'
import { clamp } from './uiControls.js'

const SEL = { a: null, b: null, sc: 0, on: false, pane: 1 }

// the sidebar, the main column and the right panel are read apart: a selection never runs from one into another
function paneOf(x) {
  const sb = st.sidebar ? Math.max(V.SW, V.SBW) : 0,
    rp = st.right ? Math.max(V.RW, V.RPW) : 0
  if (sb && x < sb) return 0
  if (rp && x > V.W - rp) return 2
  return 1
}

/** the pieces of this frame in reading order, each with the key that finds it again */
function ordered() {
  const seen = new Map()
  const list = TR.filter((r) => paneOf(r.x) === SEL.pane).map((r) => {
    const n = seen.get(r.s) || 0
    seen.set(r.s, n + 1)
    return { ...r, key: `${r.s}\u0000${n}` }
  })
  list.sort((p, q) => (Math.abs(p.y - q.y) > Math.min(p.h, q.h) * 0.5 ? p.y - q.y : p.x - q.x))
  return list
}

const chAt = (r, px0) => {
  let lo = 0,
    hi = r.s.length
  // a right-to-left piece reads from its right edge: the pointer is mirrored inside it and counted as for left to right
  const px = r.rtl ? 2 * r.x + r.m(r.s.length) - px0 : px0
  if (px <= r.x) return 0
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1
    if (r.x + r.m(mid) <= px) lo = mid
    else hi = mid - 1
  }
  if (lo < r.s.length && r.x + (r.m(lo) + r.m(lo + 1)) / 2 < px) lo++
  return lo
}

const over = (r, px, py) => Math.abs(py - r.y) <= r.h / 2 && px >= r.x - 2 && px <= r.x + r.m(r.s.length) + 2

/** the piece of text under the pointer, if any */
export const textAt = (px, py) => TR.find((r) => over(r, px, py)) || null

/** the position nearest the pointer: the line closest in height, then the character closest across */
function nearest(px, py) {
  const list = ordered()
  if (!list.length) return null
  let best = list[0]
  for (const r of list) if (Math.abs(r.y - py) < Math.abs(best.y - py) - 0.5) best = r
  return { key: best.key, ch: chAt(best, px), y: py }
}

/** a press: starts a (collapsed) selection when it lands on text; dbl picks the word, `tri` the line. Returns true when it did. */
export function startSelect(px, py, clicks = 1) {
  const r = textAt(px, py)
  if (!r) {
    clearSelect()
    return false
  }
  SEL.pane = paneOf(px)
  const p = nearest(px, py)
  if (!p) return false
  SEL.sc = st.chatSc
  SEL.on = true
  if (clicks >= 3) {
    SEL.a = { key: p.key, ch: 0, y: py }
    SEL.b = { key: p.key, ch: r.s.length, y: py }
  } else if (clicks === 2) {
    const [a, b] = wordAt(r.s, p.ch)
    SEL.a = { key: p.key, ch: a, y: py }
    SEL.b = { key: p.key, ch: b, y: py }
  } else SEL.a = SEL.b = p
  dirty()
  return true
}

export function dragSelect(px, py) {
  if (!SEL.on) return
  const p = nearest(px, py)
  if (p) SEL.b = p
  dirty()
}

export function clearSelect() {
  if (!SEL.on) return
  SEL.on = false
  SEL.a = SEL.b = null
  dirty()
}

export const hasSelection = () => SEL.on && SEL.a && SEL.b && (SEL.a.key !== SEL.b.key || SEL.a.ch !== SEL.b.ch)

export function selectEverything() {
  SEL.pane = paneOf(st.mouse[0])
  const list = ordered()
  if (!list.length) return
  SEL.sc = st.chatSc
  SEL.on = true
  SEL.a = { key: list[0].key, ch: 0, y: 0 }
  const last = list[list.length - 1]
  SEL.b = { key: last.key, ch: last.s.length, y: V.H }
}

// where an end of the selection is in this frame's list; one that scrolled out of view goes to the nearer end
function place(list, e) {
  const i = list.findIndex((r) => r.key === e.key)
  if (i >= 0) return { i, ch: clamp(e.ch, 0, list[i].s.length) }
  const below = st.chatSc < SEL.sc // scrolled up: what was above is now above the view
  return below ? { i: list.length, ch: 0 } : { i: -1, ch: 0 }
}

function span(list) {
  if (!hasSelection()) return null
  let a = place(list, SEL.a),
    b = place(list, SEL.b)
  if (a.i > b.i || (a.i === b.i && a.ch > b.ch)) [a, b] = [b, a]
  return { a, b }
}

/** what is selected, as text: a new line where the line changes, a space between pieces on one line */
export function selectedPlain() {
  const list = ordered(),
    sp = span(list)
  if (!sp) return ''
  let out = '',
    prev = null
  for (let i = Math.max(sp.a.i, 0); i <= Math.min(sp.b.i, list.length - 1); i++) {
    const r = list[i],
      from = i === sp.a.i ? sp.a.ch : 0,
      to = i === sp.b.i ? sp.b.ch : r.s.length,
      part = r.s.slice(from, to)
    if (!part) continue
    if (prev) out += Math.abs(r.y - prev.y) > prev.h * 0.5 ? '\n' : ' '
    out += part
    prev = r
  }
  return out
}

/** the highlight, drawn over everything at the end of the frame (the text shows through it) */
export function drawSelection() {
  if (!SEL.on) return
  const list = ordered(),
    sp = span(list)
  if (!sp) return
  const ox = V.OX,
    oy = V.OY,
    pg = V.PGY,
    ga = V.GA
  V.OX = V.OY = V.PGY = 0
  V.GA = 1
  for (let i = Math.max(sp.a.i, 0); i <= Math.min(sp.b.i, list.length - 1); i++) {
    const r = list[i],
      from = i === sp.a.i ? sp.a.ch : 0,
      to = i === sp.b.i ? sp.b.ch : r.s.length
    if (to <= from) continue
    const whole = r.m(r.s.length),
      x0 = r.rtl ? r.x + whole - r.m(to) : r.x + r.m(from),
      x1 = r.rtl ? r.x + whole - r.m(from) : r.x + r.m(to)
    rect(x0, r.y - r.h / 2 + 1, Math.max(2, x1 - x0), r.h - 2, '#4d7fe0', { r: 3, opacity: 0.38 })
  }
  V.OX = ox
  V.OY = oy
  V.PGY = pg
  V.GA = ga
}
