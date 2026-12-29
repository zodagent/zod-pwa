// The headline of a long run, before its details.

import { st } from './appState.js'
import { sourcesOf } from './decisionParse.js'
import { LABEL, srcInk } from './decisionRow.js'
import { disc, mw, rect, text } from './drawPrimitives.js'
import { MONO } from './renderCore.js'
import { G } from './shared.js'
import { fmtDur, toolFailed } from './toolPanel.js'

const CHIP = 24 // the height of one chip in the who-did-what row

/** After a long run, one headline before the details: what was done, in words, over a line that is green when all went well and red when something failed, and under it who did what. Returns the height. */
export function runSummary(m, X, c, w) {
  const n = m.tools.length,
    bad = m.tools.filter(toolFailed).length,
    words = `${n} steps${bad ? `, ${bad} failed` : ', all worked'}`
  text(words, X + 4, c + 10, { size: 17, weight: 500, fam: MONO, color: '#f1efe9', nb: 1 })
  rect(X, c + 24, w, 2, bad ? '#e5534b' : '#3fb97a', { opacity: 0.85 })
  // who did what, as small chips in each source's hue (a dot, the name, how many steps, how long). A chip that would run past the card's edge starts the next row.
  // The models' names are not repeated in every chip: they go in one quiet line under them.
  const left = X + 4,
    room = w - 8,
    srcs = sourcesOf(m.tools)
  let sx = left,
    sy = c + 36,
    rows = 1
  for (const { src, n, ms } of srcs) {
    const name = LABEL[src],
      count = `×${n}`,
      time = ms ? fmtDur(ms) : '',
      nw = mw(name, 12, 600),
      cw = mw(count, 12, 600),
      pw = 12 + 10 + nw + 6 + cw + (time ? 8 + mw(time, 12) : 0) + 12
    if (sx > left && sx + pw > left + room) {
      sx = left
      sy += CHIP + 4
      rows++
    }
    rect(sx, sy, pw, CHIP, srcInk(src), { r: CHIP / 2, opacity: 0.13 })
    disc(sx + 12, sy + CHIP / 2, 3, srcInk(src))
    let tx = sx + 22
    text(name, tx, sy + CHIP / 2, { size: 12, weight: 600, color: srcInk(src), nb: 1 })
    tx += nw + 6
    text(count, tx, sy + CHIP / 2, { size: 12, weight: 600, color: srcInk(src), nb: 1 })
    if (time) text(time, tx + cw + 8, sy + CHIP / 2, { size: 12, color: '#8c8a84', nb: 1 })
    sx += pw + 8
  }
  let h = 36 + rows * (CHIP + 4)
  let names = srcs
    .filter((q) => q.model)
    .map((q) => `${LABEL[q.src]} ${q.model}`)
    .join('   ·   ')
  if (names) {
    while (names.length > 4 && mw(names, 11.5) > room) names = `${names.slice(0, -2).trimEnd()}…`
    text(names, left, c + h + 4, { size: 11.5, color: '#7d7b75', nb: 1 })
    h += 20
  }
  return h + 2
}

/** How a reply stands, at the right of its header: a spinner while it works, then a small square (red when a step failed, green when all went well). */
export function replyStatus(m, right, y) {
  if (m.thinking || (m.streaming && st.busy))
    return text(G.BRL[Math.floor(performance.now() / 80) % G.BRL.length], right - 6, y, {
      size: 13,
      fam: MONO,
      color: '#e8b84a',
      align: 'c',
      nb: 1,
    })
  const bad = (m.tools || []).some(toolFailed)
  rect(right - 9, y - 3, 6, 6, bad ? '#e5534b' : '#3fb97a', { opacity: bad ? 1 : 0.8 })
}
