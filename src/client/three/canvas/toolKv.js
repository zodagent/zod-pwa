// An input or output of a tool call as labelled rows instead of raw JSON (moved out of toolPanel.js, which draws them).

import { mw } from './drawPrimitives.js'
import { wrap } from './uiControls.js'

/** An input or output as labelled rows instead of raw JSON: "key  value" pairs, nested keys joined with ›, lists joined with commas. */
function kvPairs(v, prefix = '', out = [], depth = 0) {
  if (v == null) return out
  if (typeof v === 'string') {
    const q = v.trim()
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

export function kvLayout(v, w, empty, lim) {
  const pairs = kvPairs(v)
  if (!pairs.length) return { rows: [{ k: '', lines: [empty], dim: true }], h: 18, kw: 0 }
  const shown = lim?.all ? pairs : pairs.slice(0, 14),
    kw = pairs.some((q) => q[0]) ? Math.min(150, Math.max(...shown.map((q) => mw(q[0], 12.5))) + 16) : 0,
    rows = shown.map(([k, val]) => {
      let lines = []
      for (const ln of String(val).split('\n')) lines = lines.concat(wrap(ln || ' ', w - kw, 13))
      if (lines.length > 8) {
        if (lim) lim.cut.n++
        if (!lim?.all) lines = [...lines.slice(0, 7), `… ${lines.length - 7} more lines`]
      }
      return { k, lines }
    })
  if (pairs.length > 14 && lim) lim.cut.n++
  if (pairs.length > shown.length)
    rows.push(/** @type {any} */ ({ k: '', lines: [`+ ${pairs.length - shown.length} more`], dim: true }))
  return { rows, kw, h: rows.reduce((t, q) => t + q.lines.length * 18 + 6, 0) }
}
