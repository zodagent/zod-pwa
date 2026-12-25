// A table whose columns cannot all fit scrolls sideways, a column at a time: the wheel (with Shift, or sideways on a trackpad), the two arrows
// under it, or a click on its scroll bar move it. The first column stays put, so every row keeps its name while the others go by.
import { dirty, H_, st } from './appState.js'
import { rect } from './drawPrimitives.js'
import { hit, icon } from './hitRegions.js'
import { anim } from './renderCore.js'
import { G, V } from './shared.js'

const SIZE = 13.5
const PAD = 10
st.tcol ||= {} // table -> the first scrolling column showing
st.tmax ||= {} // table -> the last first-column that can be shown
st.tanim ||= {} // table -> when and which way it last moved (the columns that arrive slide and fade in)

const sum = (a) => a.reduce((x, y) => x + y, 0)

/** Move the table one column (called by the wheel handler). */
export function tableStep(key, dir) {
  const max = st.tmax[key] || 0
  const before = st.tcol[key] || 0
  st.tcol[key] = Math.max(0, Math.min(max, before + dir))
  if (st.tcol[key] !== before) st.tanim[key] = { t0: performance.now(), dir }
  dirty()
}

/** `lines(runs, width, size)` wraps a cell. Returns { c, bottom } like the other blocks. */
export function drawScrollTable(b, X, c, width, lines, fam, natural, least) {
  const key = `${st.sel}|${b.head.map((h) => (h || []).map((r) => r.t || '').join('')).join('|')}`
  const pinned = natural.length > 2 ? 1 : 0 // the first column stays
  // a long cell wraps rather than make a column wider than the table can show beside the pinned one
  const first = pinned ? Math.min(natural[0], Math.max(least[0], 70), width * 0.38) : 0
  const ws = natural.map((w, i) => (pinned && i === 0 ? first : Math.min(w, Math.max(least[i], 230), width - first)))
  const room = width - (pinned ? ws[0] : 0)
  // the last position from which the columns after it all fit
  let max = ws.length - 1
  while (max > pinned && sum(ws.slice(max - 1, ws.length)) <= room) max--
  st.tmax[key] = Math.max(0, max - pinned)
  const from = pinned + Math.min(st.tcol[key] || 0, st.tmax[key])
  const cols = pinned ? [0] : []
  let used = pinned ? ws[0] : 0
  for (let i = from; i < ws.length; i++) {
    const w = Math.min(ws[i], width - used)
    if (w < 60 && cols.length) break
    cols.push(i)
    used += w
    if (used >= width - 1) break
  }
  const wOf = (i) =>
    i === cols.at(-1) ? Math.min(ws[i], Math.max(60, width - sum(cols.slice(0, -1).map((j) => ws[j])))) : ws[i]
  const xs = []
  let xx = 0
  for (const i of cols) {
    xs.push(xx)
    xx += wOf(i)
  }
  const an = st.tanim[key],
    k0 = an ? Math.min(1, (performance.now() - an.t0) / 240) : 1,
    ease = 1 - (1 - k0) ** 3 // the columns that come in glide and fade in over a quarter of a second
  if (k0 < 1) dirty()
  let top = c - 14
  rect(X, top, width, 1, '#3b3b39')
  const rows = [b.head, ...b.rows]
  rows.forEach((r, ri) => {
    const cells = cols.map((i) => lines(r[i] || [], wOf(i) - PAD * 2, SIZE))
    const hh = Math.max(...cells.map((ls) => ls.length)) * 19 + 14
    if (ri === 0) rect(X, top, width, hh, '#242322')
    cells.forEach((ls, k) => {
      const moving = k >= pinned,
        ga = V.GA
      if (moving) V.GA = ga * (0.2 + 0.8 * ease)
      const dx = moving && an ? an.dir * 20 * (1 - ease) : 0
      ls.forEach((l, j) => {
        G.paraLine(l, X + xs[k] + PAD + dx, top + 16 + j * 19, SIZE, fam)
      })
      V.GA = ga
    })
    rect(X, top + hh, width, 1, '#3b3b39')
    top += hh
  })
  const tableTop = c - 14
  // the pointer over the table is what the wheel reads
  hit(X, tableTop, width, top - tableTop, `tbl:${key}`, () => {}, { cur: 'default' })
  // under it: an arrow each side and a bar that shows which part is on screen
  const by = top + 14,
    trackX = X + 26,
    trackW = width - 52,
    total = sum(ws),
    seen = sum(cols.map(wOf)),
    thumbW = Math.max(28, (trackW * seen) / total),
    thumbX = anim(`tt${key}`, trackX + ((trackW - thumbW) * (st.tcol[key] || 0)) / Math.max(1, st.tmax[key]), 14)
  const can = { l: (st.tcol[key] || 0) > 0, r: (st.tcol[key] || 0) < st.tmax[key] }
  icon('chevL', X + 10, by, 12, can.l ? (H_(`${key}l`) ? '#f1efe9' : '#cfcdc7') : '#4a4945', 1.7)
  hit(X, by - 12, 24, 24, `${key}l`, () => tableStep(key, -1))
  icon('chevR', X + width - 10, by, 12, can.r ? (H_(`${key}r`) ? '#f1efe9' : '#cfcdc7') : '#4a4945', 1.7)
  hit(X + width - 24, by - 12, 24, 24, `${key}r`, () => tableStep(key, 1))
  rect(trackX, by - 2, trackW, 4, '#2d2c2a', { r: 2 })
  rect(thumbX, by - 2, thumbW, 4, '#8c8a84', { r: 2 })
  hit(trackX, by - 10, trackW, 20, `${key}t`, () => {
    const mx = st.mouse?.[0] ?? trackX
    tableStep(key, mx > thumbX + thumbW / 2 ? 1 : -1) // a click on the bar moves a column toward it
  })
  return { c: by + 30, bottom: by + 8 }
}
