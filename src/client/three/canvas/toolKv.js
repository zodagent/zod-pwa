// An input or output of a tool call as labelled rows instead of raw JSON (moved out of toolPanel.js, which draws them).

import { mw, text } from './drawPrimitives.js'
import { wrap } from './uiControls.js'

/** An input or output as labelled rows instead of raw JSON: "key  value" pairs, nested keys joined with ›, lists joined with commas. */
function kvPairs(v, prefix = '', out = [], depth = 0) {
  if (v == null) return out
  if (typeof v === 'string') {
    const q = v.trim()
    if (!q) return out // a key with nothing under it is not a row (it drew over the row below)
    if ((q[0] === '{' || q[0] === '[') && depth === 0)
      try {
        return kvPairs(JSON.parse(q), prefix, out, depth)
      } catch {}
    out.push([prefix, v])
  } else if (Array.isArray(v)) {
    if (v.every((x) => x == null || typeof x !== 'object'))
      out.push([prefix, v.map((x) => String(x)).join(', ') || '(empty list)'])
    else
      v.forEach((x, i) => {
        kvPairs(x, `${prefix}${prefix ? ' ' : ''}${i + 1}`, out, depth + 1)
      })
  } else if (typeof v === 'object') {
    const ks = Object.keys(v)
    if (!ks.length) out.push([prefix, '(empty)'])
    for (const key of ks)
      if (!(key === 'note' && depth === 0)) kvPairs(v[key], prefix ? `${prefix} › ${key}` : key, out, depth + 1) // `note` is for the model
  } else out.push([prefix, String(v)])
  return out
}

const KEY_MAX = 150 // the widest the column of keys gets; a key that does not fit in it goes on a line of its own above its value
const STACK_INDENT = 12
const rowH = (r) => (r.lines.length + (r.stack ? 1 : 0)) * 18 + 6

export function kvLayout(v, w, empty, lim) {
  const pairs = kvPairs(v)
  if (!pairs.length) return { rows: [{ k: '', lines: [empty], dim: true }], h: 18, kw: 0 }
  const shown = lim?.all ? pairs : pairs.slice(0, 14),
    fits = (k) => mw(k, 12.5) + 16 <= KEY_MAX,
    kw = Math.max(0, ...shown.filter((q) => q[0] && fits(q[0])).map((q) => mw(q[0], 12.5) + 16)),
    rows = shown.map(([k, val]) => {
      const stack = !!k && !fits(k) // a long nested key ("steps 1 › result › after › elements") used to run on into its value
      let lines = []
      for (const ln of String(val).split('\n'))
        lines = lines.concat(wrap(ln || ' ', w - (stack ? STACK_INDENT : kw), 13))
      if (!lines.length) lines = [' ']
      if (lines.length > 8) {
        if (lim) lim.cut.n++
        if (!lim?.all) lines = [...lines.slice(0, 7), `… ${lines.length - 7} more lines`]
      }
      return { k, lines, stack }
    })
  if (pairs.length > 14 && lim) lim.cut.n++
  if (pairs.length > shown.length)
    rows.push(/** @type {any} */ ({ k: '', lines: [`+ ${pairs.length - shown.length} more`], dim: true }))
  return { rows, kw, h: rows.reduce((t, q) => t + rowH(q), 0) }
}

/** Draws the rows of a kvLayout from (x, y): the key at the left with its value beside it, or (a long key) the key with its value under it. */
export function drawKv(kv, x, y, o) {
  let ry = y
  for (const row of kv.rows) {
    if (row.k) text(row.k, x, ry, { size: 12.5, color: o.key })
    const vx = x + (row.stack ? STACK_INDENT : kv.kw),
      vy = ry + (row.stack ? 18 : 0)
    row.lines.forEach((ln, k) => {
      text(ln, vx, vy + k * 18, { size: 13, ...o.val(row) })
    })
    ry += rowH(row)
  }
}
