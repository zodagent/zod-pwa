// The caret and selection of whichever text field has the keyboard (st.kb says which), shared by every field: typing, arrows, Home/End,
// Shift to select, Delete, copy / cut, a click to place the caret, a drag to select, a double click for a word.
// The state is only a position and an anchor; the text itself stays where it always was (st.input, st.search, a settings field…).

import { st } from './appState.js'
import { colAtX, flip, isRtl, xOfCol } from './bidi.js'
import { mwr as mw, rect, text } from './drawPrimitives.js'
import { SANS, T } from './renderCore.js'
import { V } from './shared.js'
import { indexAtX, lineBounds, lineMove, nextWord, prevWord, spanOf, wordAt } from './textOps.js'

const TC = { id: '', obj: null, text: null, pos: 0, anc: 0 }

const idOf = () => `${st.kb}|${st.field?.key || ''}|${st.ren?.id || ''}`

/* ---------- the typing cursor: one plain block in the theme's primary colour ---------- */
// A terminal's cursor: a solid rectangle the text sits on, the theme's primary colour (the same one the mark and the accents use), the same in every
// field — the message box, search, rename, a setting. No shapes, no face, no glow, no glide and no blink: it simply marks where the next letter goes.
let shapeDraws = 0 // for tests: how many typing cursors were drawn in the last build (one reply has one; a long streamed reply with tool calls used to draw one after every paragraph)
/** Draw the typing cursor with its left edge at `x`, centred on `y`, `h` tall. `key` is kept for callers; the cursor is one block everywhere. */
export function shapeshifter(x, y, h, _ch = '', size = 14, _key = idOf()) {
  shapeDraws++
  const w = Math.max(3, Math.round(size * 0.22)), // a slim bar, like a terminal's cursor line
    hh = Math.round(h * 0.95)
  rect(x, y - hh / 2, w, hh, T('#e8b84a'), { r: w / 2 })
}

/** How far an empty field placeholder is moved right while the field has the keyboard: it starts a few pixels after the cursor, never under it. */
export const caretSlot = (focused) => (focused ? 8 : 0)
export const caretDraws = () => shapeDraws
export const caretReset = () => {
  shapeDraws = 0
}

/** the text of the field that has the keyboard */
export function targetText() {
  const k = st.kb
  if (k === 'input') return st.input
  if (k === 'search') return st.search
  if (k === 'rename') return st.ren ? st.ren.text : ''
  if (k === 'palette') return st.pal
  if (k === 'field' && st.field) return String((st.field.obj || st.settings)[st.field.key] || '')
  return ''
}

function setTargetText(v) {
  const k = st.kb
  if (k === 'input') st.input = v
  else if (k === 'search') st.search = v
  else if (k === 'rename' && st.ren) st.ren.text = v
  else if (k === 'palette') {
    st.pal = v
    st.palSel = 0
  } else if (k === 'field' && st.field) {
    ;(st.field.obj || st.settings)[st.field.key] = v
    V.persist()
  }
}

/** The caret and the selection for `s` (the field's text). A text that changed behind our back (sent, history, a new target) puts the caret at the end. */
function sel(s = targetText()) {
  const id = idOf(),
    obj = st.field?.obj
  if (TC.id !== id || TC.obj !== obj || TC.text !== s) {
    TC.id = id
    TC.obj = obj
    TC.text = s
    TC.pos = TC.anc = s.length
  }
  TC.pos = Math.min(Math.max(TC.pos, 0), s.length)
  TC.anc = Math.min(Math.max(TC.anc, 0), s.length)
  return { a: Math.min(TC.pos, TC.anc), b: Math.max(TC.pos, TC.anc), pos: TC.pos, anc: TC.anc }
}

const commit = (nt, pos) => {
  setTargetText(nt)
  TC.text = nt
  TC.pos = TC.anc = pos
  st.caret = true
}

/** type or paste `t`: it replaces the selection */
export function put(t) {
  const s = targetText(),
    { a, b } = sel(s)
  commit(s.slice(0, a) + t + s.slice(b), a + t.length)
}

/** Backspace (dir -1) or Delete (dir 1); `word` takes a whole word. A selection is removed first. */
export function del(dir, word) {
  const s = targetText(),
    { a, b, pos } = sel(s)
  if (a !== b) return commit(s.slice(0, a) + s.slice(b), a)
  const to = dir < 0 ? (word ? prevWord(s, pos) : pos - 1) : word ? nextWord(s, pos) : pos + 1
  const lo = Math.max(0, Math.min(pos, to)),
    hi = Math.min(s.length, Math.max(pos, to))
  if (lo === hi) return
  commit(s.slice(0, lo) + s.slice(hi), lo)
}

/** move the caret to `to`; with `extend` the anchor stays, so the text between them is selected */
function moveTo(to, extend) {
  const s = targetText()
  sel(s)
  TC.pos = Math.min(Math.max(to, 0), s.length)
  if (!extend) TC.anc = TC.pos
  st.caret = true
}

/** the arrow keys, Home and End. Returns false for a key this does not handle. */
export function arrow(k0, { shift, ctrl }) {
  let k = k0
  const s = targetText(),
    { a, b, pos } = sel(s),
    has = a !== b,
    [l0, l1] = lineBounds(s, pos)
  // in a right-to-left line the left arrow goes forward in the text and the right arrow back
  if (isRtl(s.slice(l0, l1)) && (k === 'ArrowLeft' || k === 'ArrowRight'))
    k = k === 'ArrowLeft' ? 'ArrowRight' : 'ArrowLeft'
  if (k === 'ArrowLeft') moveTo(has && !shift ? a : ctrl ? prevWord(s, pos) : pos - 1, shift)
  else if (k === 'ArrowRight') moveTo(has && !shift ? b : ctrl ? nextWord(s, pos) : pos + 1, shift)
  else if (k === 'Home') moveTo(ctrl ? 0 : lineBounds(s, pos)[0], shift)
  else if (k === 'End') moveTo(ctrl ? s.length : lineBounds(s, pos)[1], shift)
  else if ((k === 'ArrowUp' || k === 'ArrowDown') && s.includes('\n')) {
    const to = lineMove(s, pos, k === 'ArrowUp' ? -1 : 1)
    if (to == null) moveTo(k === 'ArrowUp' ? 0 : s.length, shift)
    else moveTo(to, shift)
  } else return false
  return true
}

export function selectAll() {
  const s = targetText()
  sel(s)
  TC.anc = 0
  TC.pos = s.length
}

export const selectedText = () => {
  const s = targetText(),
    { a, b } = sel(s)
  return s.slice(a, b)
}

/** remove the selection (cut) */
export function cutSelection() {
  const s = targetText(),
    { a, b } = sel(s)
  if (a !== b) commit(s.slice(0, a) + s.slice(b), a)
}

/* ---------- drawing ---------- */
const SELECT = '#2f5aa8'

/**
 * Draw an editable single line: the selection band, the text, the caret. Long text is windowed so the caret stays in view (`maxW`).
 * `active` is true while this field has the keyboard; `secret` shows dots. Returns the width drawn.
 */
export function editText(str, x, y, o = {}) {
  const { size = 14, weight = 400, fam = SANS, color = '#efede7', active = false, maxW = 1e9, secret = false } = o
  const full = secret ? '•'.repeat(str.length) : str,
    m = (t) => mw(t, size, weight, fam),
    s0 = active ? sel(str) : { a: full.length, b: full.length, pos: full.length },
    ch = o.ch || Math.round(size * 1.4)
  let off = Math.max(0, s0.pos - 400),
    end = full.length
  while (off < s0.pos && m(full.slice(off, s0.pos)) > maxW - 6) off++
  while (end > s0.pos && m(full.slice(off, end)) > maxW) end--
  const shown = full.slice(off, end)
  const a = Math.min(Math.max(s0.a - off, 0), shown.length),
    b = Math.min(Math.max(s0.b - off, 0), shown.length)
  if (active && s0.a !== s0.b && b > a) {
    const xa = m(shown.slice(0, a))
    rect(x + xa, y - ch / 2, m(shown.slice(a, b)), ch, SELECT, { r: 3 })
  }
  // the cursor is drawn first so every letter stays on top of it and the last one is always readable
  if (active && s0.a === s0.b) shapeshifter(x + m(shown.slice(0, s0.pos - off)) + 1, y, ch, '', size)
  const tw = shown ? text(shown, x, y, { size, weight, fam, color, raw: 1, nofade: 1 }) : 0
  if (active) V.tgeo = { id: idOf(), x: x + V.OX, y: y + V.OY + V.PGY, size, weight, fam, full, off, end, ch }
  return tw
}

/** the character index under the pointer in the field last drawn with editText / composer lines, or null */
function indexAtPoint(px, py) {
  const g = V.tgeo
  if (!g || g.id !== idOf()) return null
  if (g.lines) {
    if (!g.lines.length) return 0
    let best = g.lines[0]
    g.lines.forEach((l) => {
      if (Math.abs(l.y - py) < Math.abs(best.y - py)) best = l
    })
    const m = (t) => mw(t, g.size, g.weight, g.fam),
      col = best.rtl ? colAtX(best.t, px, g.x, g.w, true, m) : indexAtX(best.t, g.x, px, m)
    return best.start + col
  }
  if (Math.abs(py - g.y) > g.ch * 1.2 + 10) return null
  const shown = g.full.slice(g.off, g.end)
  return g.off + indexAtX(shown, g.x, px, (t) => mw(t, g.size, g.weight, g.fam))
}

/** a press on the focused field: place the caret there (a double click picks the word); returns true when it was a text hit */
export function pressAt(px, py, dbl) {
  const i = indexAtPoint(px, py)
  if (i == null) return false
  if (dbl) {
    const [a, b] = wordAt(targetText(), i)
    sel()
    TC.anc = a
    TC.pos = b
  } else moveTo(i, false)
  st.caret = true
  return true
}

/** the pointer moved with the button down after pressAt: extend the selection */
export function dragTo(px, py) {
  const i = indexAtPoint(px, py)
  if (i == null) return false
  moveTo(i, true)
  return true
}

/** The multi-line message box: its last six wrapped lines from (x, y), the selection behind them, the caret, and where the lines are for the mouse. */
// The message box shows what you write the way it will read: a heading line and a list marker take the theme's primary colour, a code fence is
// dimmed, the rest is plain. Colour only (never a heavier weight or another size), so the caret and the selection stay exactly where they are.
const MD_HEAD = /^#{1,6}\s/,
  MD_FENCE = /^\s*```/,
  MD_LIST = /^(\s*(?:[-*+]|\d+[.)])\s)/

function paintLine(t, x, y) {
  const ink = '#efede7'
  if (MD_HEAD.test(t)) return text(t, x, y, { size: 15, color: '#e8b84a', raw: 1, nofade: 1 })
  if (MD_FENCE.test(t)) return text(t, x, y, { size: 15, color: '#8c8a84', raw: 1, nofade: 1 })
  const m = MD_LIST.exec(t)
  if (!m) return text(t, x, y, { size: 15, color: ink, raw: 1, nofade: 1 })
  text(m[1], x, y, { size: 15, color: '#e8b84a', raw: 1, nofade: 1 })
  return text(t.slice(m[1].length), x + mw(m[1], 15), y, { size: 15, color: ink, raw: 1, nofade: 1 })
}

export function drawInputLines(sp, x, y, active, rowsShown = 6, w = 0) {
  const first = Math.max(0, sp.length - rowsShown),
    se = active ? sel(targetText()) : null,
    cp = se ? spanOf(sp, se.pos) : null,
    rows = [],
    m = (t) => mw(t, 15)
  // a right-to-left line is laid against the right edge of the box (`w` wide) and its columns count from there
  const rtlOf = (l) => w > 0 && flip(isRtl(l.t)),
    xAt = (l, col) => xOfCol(l.t, col, x, w, rtlOf(l), m)
  if (active && se.a === se.b && cp.li >= first) {
    const l = sp[cp.li]
    shapeshifter(xAt(l, cp.col) + (rtlOf(l) ? -5 : 1), y + (cp.li - first) * 22, 20, l.t.charAt(cp.col), 15)
  }
  sp.slice(first).forEach((l, i) => {
    const yy = y + i * 22,
      end = l.start + l.t.length,
      rtl = rtlOf(l)
    if (se && se.a !== se.b && se.b >= l.start && se.a <= end) {
      const a = Math.max(se.a, l.start) - l.start,
        b = Math.min(se.b, end) - l.start,
        extra = se.b > end && se.a <= end ? 6 : 0,
        xa = xAt(l, a),
        xb = xAt(l, b)
      rect(Math.min(xa, xb) - (rtl ? extra : 0), yy - 11, Math.abs(xb - xa) + extra, 22, SELECT, { r: 3 })
    }
    paintLine(l.t, rtl ? x + w - m(l.t) : x, yy)
    rows.push({ t: l.t, start: l.start, y: yy + V.OY + V.PGY, rtl })
  })
  if (!active) return
  V.tgeo = { id: 'input||', x: x + V.OX, w, size: 15, weight: 400, fam: SANS, lines: rows }
}
