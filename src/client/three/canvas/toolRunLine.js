// The headline of a long run, before its details.

import { st } from './appState.js'
import { sourcesOf } from './decisionParse.js'
import { LABEL, srcInk } from './decisionRow.js'
import { mw, rect, text } from './drawPrimitives.js'
import { MONO } from './renderCore.js'
import { G } from './shared.js'
import { fmtDur, toolFailed } from './toolPanel.js'

/** After a long run, one headline before the details: what was done, in words, over a line that is green when all went well and red when something failed, and under it who did what. Returns the height. */
export function runSummary(m, X, c, w) {
  const n = m.tools.length,
    bad = m.tools.filter(toolFailed).length,
    words = `${n} steps${bad ? `, ${bad} failed` : ', all worked'}`
  text(words, X + 4, c + 10, { size: 17, weight: 500, fam: MONO, color: '#f1efe9', nb: 1 })
  rect(X, c + 24, w, 2, bad ? '#e5534b' : '#3fb97a', { opacity: 0.85 })
  // who did what, each in its own hue: how many steps and how much time System 1 (by its model's name), System 2, Zod System 3 (with its version) and the tools took.
  // A part that would run past the card's right edge goes to the next line, and one that is wider than the card on its own is cut with an ellipsis.
  const left = X + 4,
    room = w - 8
  let sx = left,
    sy = c + 44,
    lines = 0
  for (const { src, n, ms, model } of sourcesOf(m.tools)) {
    let part = `${LABEL[src]}${model ? ` · ${model}` : ''} ×${n}${ms ? ` · ${fmtDur(ms)}` : ''}`
    while (part.length > 4 && mw(part, 12) > room) part = `${part.slice(0, -2).trimEnd()}…`
    const pw = mw(part, 12)
    if (sx > left && sx + pw > left + room) {
      sx = left
      sy += 18
      lines++
    }
    text(part, sx, sy, { size: 12, color: srcInk(src), nb: 1 })
    sx += pw + 24
  }
  return 62 + lines * 18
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
