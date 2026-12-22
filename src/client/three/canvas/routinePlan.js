import { hashCol } from './appCatalog.js'
import { dirty, H_, st } from './appState.js'
import { mw, rect, text } from './drawPrimitives.js'
import { hit, icon } from './hitRegions.js'
import { tile } from './pageWidgets.js'
import { G } from './shared.js'

/** One list panel for routines: rows told apart by hairlines, day/section headers inside it, and whatever each row wants on its right. */
function _rtList(x, y, w, rows) {
  const hs = rows.map((r) => r.h || (r.head ? 30 : 52)),
    H = hs.reduce((a, b) => a + b, 0)
  rect(x, y, w, H, '#1d1c1b', { r: 12, stroke: '#2c2c2a' })
  let ry = y
  rows.forEach((r, i) => {
    const h = hs[i],
      cy = ry + (r.head ? h / 2 : 26)
    if (r.head) {
      text(r.head, x + 18, cy + 2, { size: 10.5, weight: 700, color: '#7d7b75' })
      if (r.note) text(r.note, x + w - 18, cy + 2, { size: 11.5, color: '#6f6d68', align: 'r' })
      ry += h
      return
    }
    if (i && !rows[i - 1].head) rect(x + 14, ry, w - 28, 1, '#2a2a28')
    const hv = H_(r.id)
    if (hv) rect(x + 4, ry + 3, w - 8, 46, '#232322', { r: 9 })
    if (r.ic) icon(r.ic, x + 30, cy, 17, r.col || '#8c8a84', 1.5)
    else tile(x + 14, cy - 15, 30, r.name, hashCol(r.name))
    hit(x, ry, w, 52, r.id, r.fn)
    const rw = r.right ? r.right(x + w - 14, cy) : 0,
      room = w - 62 - rw - 18
    let t = r.name
    while (t.length > 3 && mw(t, 14, 500) > room) t = t.slice(0, -2)
    text(t === r.name ? t : `${t}…`, x + 58, cy - 8, { size: 14, weight: 500, color: r.dim ? '#a3a19b' : '#f1efe9' })
    let sub = r.sub || ''
    while (sub.length > 3 && mw(sub, 12) > room) sub = sub.slice(0, -2)
    if (sub) text(sub === r.sub ? sub : `${sub}…`, x + 58, cy + 10, { size: 12, color: r.subCol || '#8c8a84' })
    if (r.after) r.after(ry + 52, h - 52)
    ry += h
  })
  return H
}

// One list, nothing hidden behind tabs: each routine says when it runs, how its last run went, and has Run and an on/off switch.
const _ask = () => {
  st.input = 'Make me a routine that '
  st.view = 'chat'
  st.modal = null
  st.kb = 'input'
  G.focusSink()
  dirty()
}

export const hash6 = (t) => {
  let h = 5381
  for (let i = 0; i < t.length; i++) h = ((h << 5) + h + t.charCodeAt(i)) >>> 0
  return h.toString(16).padStart(8, '0').slice(0, 6)
}

export const rtCalls = (r) =>
  (String(r.script || '').match(/zod\.[a-z]+\.[a-z_]+/g) || []).filter((v, i, a) => a.indexOf(v) === i)

export const rtRead = (g) => /\.(find|list|diagnose|get|fetch|inspect)$/.test(g)

export function rtPlan(r) {
  const items = rtCalls(r).map((g) => ({
    call: g,
    state: rtRead(g) ? 'reads' : (r.grants || []).includes(g) ? 'granted' : 'waiting',
  }))
  st.rtPlan = { rid: r.id, items, at: Date.now() }
  dirty()
}
