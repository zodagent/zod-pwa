// Minimal pieces for the chat's quiet blocks (the theme and the context): a line of plain words you can press, and a short list of lines. No boxes, no
// pills, no icons: text, a thin underline when pointed at, and gold for what is on.

import { H_, st } from './appState.js'
import { clip } from './chatSay.js'
import { mw, rect, text } from './drawPrimitives.js'
import { hit, icon } from './hitRegions.js'
import { MONO } from './renderCore.js'
import { V } from './shared.js'

/** Words in a line that wraps: [{ label, on, dim, color, fn }]. Returns the height it took. */
export function hintLine(x, y, w, items, id, right = false) {
  // right: all of it on one line, pushed to the right edge (the label is on the left of the same line: justify between)
  const total = items.reduce((n, it) => n + mw(it.label, 12.5, it.on ? 600 : 500) + 20, -20)
  let hx = right && total <= w ? x + w - total : x,
    hy = y
  items.forEach((it, i) => {
    const wt = it.on ? 600 : 500,
      key = `${id}${i}`
    // a label wider than the line is broken into lines of its own (a small screen)
    const lines = mw(it.label, 12.5, wt) > w ? wrapLabel(it.label, w, wt) : [it.label]
    if (hx > x && hx + mw(lines[0], 12.5, wt) > x + w) {
      hx = x
      hy += 22
    }
    const hv = H_(key)
    lines.forEach((ln, k) => {
      const tw = mw(ln, 12.5, wt),
        lx = k ? x : hx,
        ly = hy + k * 22
      text(ln, lx, ly + 8, {
        size: 12.5,
        weight: wt,
        color: it.on ? '#e8b84a' : hv ? '#ffffff' : it.color || (it.dim ? '#6f6d68' : '#8c8a84'),
        nb: 1,
      })
      if (hv && it.fn) rect(lx, ly + 17, tw, 1, '#ffffff', { opacity: 0.6 })
      if (it.fn) hit(lx - 4, ly - 4, tw + 12, 24, `${key}_${k}`, it.fn)
    })
    const last = lines.at(-1)
    hy += (lines.length - 1) * 22
    hx = (lines.length > 1 ? x : hx) + mw(last, 12.5, wt) + 20
  })
  return hy - y + 24
}

/** A label broken into lines no wider than w, at spaces. */
function wrapLabel(label, w, wt) {
  const lines = []
  let cur = ''
  for (const word of String(label).split(' ')) {
    const next = cur ? `${cur} ${word}` : word
    if (cur && mw(next, 12.5, wt) > w) {
      lines.push(cur)
      cur = word
    } else cur = next
  }
  if (cur) lines.push(cur)
  return lines
}

/** The buttons at the right end of a row (Dismiss, Mark read, Open), the last one at `right`. */
function drawActions(acts, widths, right, yy, idp) {
  let ax = right
  acts.forEach((act, j) => {
    const key = `${idp}${j}`,
      hv = H_(key)
    text(act.label, ax, yy + 9, {
      size: 12.5,
      weight: 600,
      color: hv ? '#ffffff' : act.on ? '#e8b84a' : act.danger ? '#c0605a' : '#8c8a84',
      align: 'r',
      nb: 1,
    })
    if (hv) rect(ax - widths[j], yy + 18, widths[j], 1, '#ffffff', { opacity: 0.6 })
    hit(ax - widths[j] - 8, yy - 4, widths[j] + 16, 26, key, act.fn)
    ax -= widths[j] + 16
  })
}

/** A short list, one line each: { mark, text, chip ("×3" after the title), tag (the folder, muted), fold ({ open, fn }: a chevron that opens a group), indent, sub, dim, action: { label, fn, danger } }; a small head above it. Returns the height. */
export function listLines(x, y, w, head, rows, id) {
  let yy = y
  if (head) {
    text(head, x, yy + 8, { size: 10.5, weight: 700, color: '#7d7b75', nb: 1 })
    yy += 24
  }
  rows.forEach((r, i) => {
    const acts = r.actions || (r.action ? [r.action] : []),
      widths = acts.map((a) => mw(a.label, 12.5, 600)),
      aw = widths.reduce((n, v) => n + v + 16, 0)
    const xi = x + (r.indent || 0) // a member of an opened group sits a little in
    text(r.mark || '·', xi + 2, yy + 9, { size: 13, color: r.markColor || '#6f6d68', nb: 1 })
    // the title gets what is left of the line after the buttons, the time, the folder, the count and the chevron (measured, not guessed)
    const avail =
      w -
      aw -
      (r.indent || 0) -
      34 -
      (r.sub ? mw(clip(r.sub, 60), 12) + 24 : 0) -
      (r.chip ? mw(r.chip, 12, 600) + 16 : 0) -
      (r.tag ? mw(clip(r.tag, 14), 12) + 14 : 0) -
      (r.fold ? 22 : 0)
    let shown = r.text
    while (shown.length > 4 && mw(shown, 13) > avail) shown = shown.slice(0, -2)
    const tw = text(shown === r.text ? shown : `${shown.trimEnd()}…`, xi + 20, yy + 9, {
      size: 13,
      color: r.dim ? '#6f6d68' : '#d3d1cb',
      nb: 1,
    })
    let cx = xi + 20 + tw + 9
    if (r.tag) cx += text(clip(r.tag, 14), cx, yy + 9, { size: 12, color: '#6f6d68', nb: 1 }) + 9 // the folder it is from
    if (r.fold) {
      // a group that holds several: a chevron and how many, like a folded parent chat in the sidebar; a press opens or shuts it
      const fid = `${id}${i}f`,
        hv = H_(fid),
        ink = hv ? '#f1efe9' : '#a9a7a1',
        n = r.chip || ''
      icon(r.fold.open ? 'chevD' : 'chevR', cx + 4, yy + 10, 11, ink, 1.6)
      if (n) text(n, cx + 16, yy + 9, { size: 12, weight: 600, color: ink, nb: 1 })
      hit(xi + 16, yy - 4, tw + (cx - xi - 20 - tw) + 24 + (n ? mw(n, 12, 600) : 0), 26, fid, r.fold.fn)
    } else if (r.chip) text(r.chip, cx, yy + 9, { size: 12, weight: 600, color: '#8c8a84', nb: 1 }) // how many of the same: "×3"

    if (r.sub)
      text(clip(r.sub, 60), x + w - aw - 8, yy + 9, { size: 12, color: r.subColor || '#6f6d68', align: 'r', nb: 1 })
    drawActions(acts, widths, x + w, yy, `${id}${i}_`)
    yy += 24
  })
  return yy - y + 6
}

/** The big line of a quiet block: words in the typewriter face over a thin line in a colour. Returns the height. */
export function headline(x, y, w, words, color) {
  text(words, x + 4, y + 18, { size: 22, weight: 500, fam: MONO, color: '#f1efe9', nb: 1 })
  rect(x, y + 36, w, 2, color || '#55534e', { opacity: 0.9 })
  return 52
}

/** A scale as a line: a thin track that fills gold up to the value, a small bar for a handle, and faint ticks for the steps. It drags like any slider. */
export function lineSlider(x, y, w, val, min, max, id, key, obj, step) {
  const t = Math.max(0, Math.min(1, (val - min) / (max - min || 1))),
    steps = Math.round((max - min) / (step || 1)),
    hv = H_(id) || (st.drag && st.drag.id === id)
  if (steps > 0 && steps <= 20) for (let i = 0; i <= steps; i++) rect(x + (w * i) / steps - 0.5, y + 6, 1, 4, '#55534e')
  rect(x, y - 1, w, 2, '#3a3936')
  rect(x, y - 1, w * t, 2, '#e8b84a')
  rect(x + w * t - 1.5, y - 9, 3, 18, hv ? '#ffffff' : '#e8b84a')
  hit(x - 10, y - 14, w + 20, 28, id, () => {}, {
    drag: 'slider',
    cur: 'ew-resize',
    slider: { x: x + V.OX, w, min, max, key, obj, step },
  })
}

/** The day over a part of the chat: a flat band in the chat's own ground so the word reads over any picture, the day in light words, a thin line after it. */
export function dayDivider(x, y, w, label) {
  const word = label.toUpperCase(),
    lw = mw(word, 10.5, 700)
  rect(x - 6, y - 11, w + 12, 22, '#1d1c1b', { r: 10 }) // the same rounding as the message cards
  text(word, x + 6, y, { size: 10.5, weight: 700, color: '#d3d1cb', nb: 1 })
  rect(x + 6 + lw + 12, y, w - lw - 24, 1, '#77756f')
}
