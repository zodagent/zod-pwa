// The headline of a long run, before its details.

import { st } from './appState.js'
import { sourcesOf } from './decisionParse.js'
import { LABEL, srcInk } from './decisionRow.js'
import { mw, rect, text } from './drawPrimitives.js'
import { MONO } from './renderCore.js'
import { G } from './shared.js'
import { fmtDur, toolFailed } from './toolPanel.js'

const ROW = 20 // the height of one row in the who-did-what list

/** After a long run, one headline before the details: what was done, in words, over a line that is green when all went well and red when something failed, and under it who did what. Returns the height. */
export function runSummary(m, X, c, w) {
  const n = m.tools.length,
    bad = m.tools.filter(toolFailed).length,
    words = `${n} steps${bad ? `, ${bad} failed` : ', all worked'}`
  text(words, X + 4, c + 10, { size: 17, weight: 500, fam: MONO, color: '#f1efe9', nb: 1 })
  rect(X, c + 24, w, 2, bad ? '#e5534b' : '#3fb97a', { opacity: 0.85 })
  // who did what, as a quiet aligned list (no boxes): the source's name in its hue, its model in grey, and on the right how many steps and how long.
  const left = X + 4,
    right = X + w - 4,
    srcs = sourcesOf(m.tools),
    nameW = Math.max(0, ...srcs.map((q) => mw(LABEL[q.src], 12, 600))) + 18
  srcs.forEach(({ src, n, ms, model }, i) => {
    const y = c + 42 + i * ROW,
      time = ms ? fmtDur(ms) : '',
      timeW = time ? mw(time, 12) : 0,
      countW = mw(`×${n}`, 12, 600),
      tail = countW + (time ? 10 + timeW : 0) // the right column
    text(LABEL[src], left, y, { size: 12, weight: 600, color: srcInk(src), nb: 1 })
    if (model) {
      let name = model
      const room = right - left - nameW - tail - 16
      while (name.length > 4 && mw(name, 12) > room) name = `${name.slice(0, -2).trimEnd()}…`
      text(name, left + nameW, y, { size: 12, color: '#8c8a84', nb: 1 })
    }
    if (time) text(time, right, y, { size: 12, color: '#8c8a84', align: 'r', nb: 1 })
    text(`×${n}`, right - (time ? timeW + 10 : 0), y, { size: 12, weight: 600, color: srcInk(src), align: 'r', nb: 1 })
  })
  return 36 + srcs.length * ROW + 6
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
