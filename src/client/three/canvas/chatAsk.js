// How Zod asks in the chat. A setting is not a form row: it is a question in Zod's voice with the answers right under it, as pills. The one that
// holds now is lit; pressing another changes it at once and Zod says what it did in the next message. Nothing here has a box, a divider or a dropdown:
// it reads like the agent speaking, and the answers are things you press.

import { H_ } from './appState.js'
import { disc, mw, rect, text } from './drawPrimitives.js'
import { hit } from './hitRegions.js'
import { inlineField } from './inlineField.js'
import { MONO } from './renderCore.js'
import { V } from './shared.js'
import { wrap } from './uiControls.js'

const GAP = 4
const CH = 24

/** How many more things of the block being drawn may show now: a block appears one thing after another, not all at once (see chatPanels.js). */
const reveal = { left: Infinity }

/** One more thing may show: true (and it is counted) while the block still has some to show. */
export const take = () => reveal.left-- > 0

/** One answer, as plain words: gold when it is the one that holds now, underlined when pointed at. Returns its width. */
const widthOf = (c) => mw(c.label, 12.5, c.on ? 600 : 500) + 22 + (c.dots?.length ? c.dots.length * 13 + 6 : 0)

function chip(x, y, c, id) {
  const w = widthOf(c),
    hv = H_(id),
    my = y + CH / 2
  let tx = x
  for (const d of c.dots || []) {
    rect(tx, my - 5, 10, 10, d)
    tx += 13
  }
  if (c.dots?.length) tx += 6
  const tw = mw(c.label, 12.5, c.on ? 600 : 500)
  text(c.label, tx, my, {
    size: 12.5,
    weight: c.on ? 600 : 500,
    color: hv ? '#ffffff' : c.on ? '#e8b84a' : c.danger ? '#c0605a' : '#8c8a84',
    nb: 1,
  })
  if (hv) rect(tx, my + 9, tw, 1, '#ffffff', { opacity: 0.6 })
  hit(x - 4, y, w, CH, id, c.fn)
  return w
}

/** One thing as a line: a dot, its name, a line on where it stands, and what can be done with it at the right (or under it when it is narrow). */
function cardRow(x, y, w, it, id) {
  const list = it.chips || [],
    chipsW = list.reduce((a, c) => a + widthOf(c) + GAP, 0),
    side = chipsW > 0 && chipsW + 60 + 150 <= w,
    h = side || !list.length ? 30 : 30 + CH,
    room = (side ? w - chipsW - 8 : w) - 28
  disc(x + 8, y + 15, 4.5, it.dot || '#55534e')
  let t = String(it.title || '')
  while (t.length > 4 && mw(t, 13.5, 600) > room) t = `${t.slice(0, -2)}…`
  text(t, x + 22, y + 15, { size: 13.5, weight: 600, color: it.dim ? '#7d7b75' : '#e3e1db', nb: 1 })
  const left = room - mw(t, 13.5, 600) - 14
  let sub = String(it.sub ?? it.hint ?? '')
  while (sub.length > 4 && mw(sub, 12) > left) sub = `${sub.slice(0, -2)}…`
  if (sub && left > 40)
    text(sub, x + 22 + mw(t, 13.5, 600) + 14, y + 15, { size: 12, color: it.subColor || '#6f6d68', nb: 1 })
  if (list.length) {
    let cx = side ? x + w - chipsW + GAP : x + 22
    const cy = side ? y + (30 - CH) / 2 : y + 28
    list.forEach((c, k) => {
      chip(cx, cy, c, `${id}c${k}`)
      cx += widthOf(c) + GAP
    })
  }
  return h
}

/** A row of pills that wraps. Returns the height it took. */
function chips(x, y, w, list, key) {
  let cx = x,
    cy = y
  list.forEach((c, i) => {
    const cw = widthOf(c)
    if (cx + cw > x + w && cx > x) {
      cx = x
      cy += CH + GAP
    }
    chip(cx, cy, c, `${key}c${i}`)
    cx += cw + GAP
  })
  return cy + CH - y
}

/** A grid of places to go, as plain words: its name and a line on where it stands. */
export function tiles(x, y, w, list, key) {
  const cols = w >= 560 ? 3 : 2,
    gap = 14,
    tw = Math.floor((w - gap * (cols - 1)) / cols),
    th = 44
  const shown = list.slice(0, Math.max(0, Math.min(list.length, reveal.left)))
  reveal.left -= shown.length
  shown.forEach((t, i) => {
    const tx = x + (i % cols) * (tw + gap),
      ty = y + Math.floor(i / cols) * th,
      id = `${key}t${i}`,
      hv = H_(id)
    if (t.warn) disc(tx + 4, ty + 10, 4, '#e5534b')
    text(t.title, tx + (t.warn ? 16 : 0), ty + 10, {
      size: 13.5,
      weight: 600,
      color: hv ? '#ffffff' : '#e3e1db',
      nb: 1,
    })
    if (hv) rect(tx, ty + 19, mw(t.title, 13.5, 600), 1, '#ffffff', { opacity: 0.6 })
    let sub = t.sub || ''
    while (sub.length > 4 && mw(sub, 12) > tw - 8) sub = `${sub.slice(0, -2)}…`
    text(sub, tx, ty + 28, { size: 12, color: t.warn ? '#c0605a' : '#6f6d68', nb: 1 })
    hit(tx - 4, ty - 4, tw, th, id, t.fn)
  })
  return Math.ceil(shown.length / cols) * th - 6
}

/** The questions of one block, in Zod's voice: { title, hint, now, chips: [{ label, on, fn }] }. Returns the height. */
export function ask(x, y, w, items, key) {
  let yy = y
  items.forEach((it, i) => {
    if (!take()) return
    if (it.stats) {
      // a strip of numbers: what is going on, at a glance
      const n = it.stats.length,
        sw = Math.floor(w / n)
      it.stats.forEach((st2, k) => {
        const sx = x + k * sw
        text(String(st2.value), sx + 4, yy + 16, {
          size: 20,
          weight: 500,
          fam: MONO,
          color: st2.color || '#f1efe9',
          nb: 1,
        })
        text(st2.label, sx + 4, yy + 38, { size: 11.5, color: '#7d7b75', nb: 1 })
      })
      yy += 56
      return
    }
    if (it.card) {
      yy += cardRow(x, yy, w, it, it.id || `${key}${i}`) + 4
      return
    }
    if (it.big) {
      // the opening of a group: its name in the typewriter face over a thin line, what it is for under it
      text(it.big, x + 4, yy + 18, { size: 22, weight: 500, fam: MONO, color: '#f1efe9', nb: 1 })
      rect(x, yy + 36, w, 2, '#e8b84a', { opacity: 0.9 })
      let hy = yy + 54
      if (it.hint)
        wrap(it.hint, w - 8, 12.5).forEach((l) => {
          text(l, x + 4, hy + 3, { size: 12.5, color: '#7d7b75', nb: 1 })
          hy += 17
        })
      yy = hy + 10
      return
    }
    if (it.head) {
      text(it.head, x, yy + 8, { size: 10.5, weight: 700, color: '#7d7b75' })
      yy += 26
      return
    }
    yy += question(x, yy, w, it, key, i) + (i < items.length - 1 ? 0 : -20)
    return
  })
  return yy - y
}

/** One question: its name (and its value at the right), what it is for, and the answers. Returns its height. */
function question(x, y, w, it, key, i) {
  let yy = y
  const list = it.chips || [],
    cw = list.reduce((a, c) => a + widthOf(c) + GAP, 0),
    tw = it.title ? mw(it.title, 14, 600) : 0,
    inline = it.title && list.length > 0 && list.length <= 5 && tw + 24 + cw <= w // a few short answers sit on the title's line, in front
  if (it.title) {
    text(it.title, x, yy + 9, { size: 14, weight: 600, color: '#ebe9e3', nb: 1 })
    if (inline) {
      let cx = x + w - (cw - GAP - 22)
      list.forEach((c, k) => {
        chip(cx, yy + 9 - CH / 2, c, `${it.id || `${key}${i}`}c${k}`)
        cx += widthOf(c) + GAP
      })
    } else if (it.value) {
      let v = String(it.value)
      while (v.length > 4 && mw(v, 12.5, 600) > w * 0.5) v = `${v.slice(0, -2)}…`
      text(v, x + w, yy + 9, { size: 12.5, weight: 600, color: it.valueColor || '#e8b84a', align: 'r', nb: 1 })
    }
    yy += 22
  }
  if (it.now) {
    text(it.now, x, yy + 5, { size: 12.5, color: '#b9b7b1' })
    yy += 18
  }
  if (it.hint)
    wrap(it.hint, w, 12.5).forEach((l) => {
      text(l, x, yy + 5, { size: 12.5, color: '#7d7b75' })
      yy += 17
    })
  if (it.field) {
    yy += 8 // a clear gap between the hint and the box
    yy += inlineField(x, yy, w, it.field.obj, it.field.key, it.field.id || `${it.id || `${key}${i}`}f`, it.field)
    yy += 6 // and between the box and whatever follows
  }
  if (list.length && !inline) yy += 8 + chips(x, yy + 2, w, list, it.id || `${key}${i}`)
  yy += 14
  return yy - y
}

/** A block in the chat with no box at all: the questions sit in the message like the words around them. */
export function plain(X, c, width, build) {
  const top = c - 10,
    was = V.dry
  const left = reveal.left
  V.dry = true
  const h = build(X, top + 4, width)
  V.dry = was
  reveal.left = left
  build(X, top + 4, width)
  return { c: top + h + 18, bottom: top + h }
}
