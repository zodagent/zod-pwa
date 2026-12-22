// The headline of a long run, before its details.

import { st } from './appState.js'
import { rect, text } from './drawPrimitives.js'
import { MONO } from './renderCore.js'
import { G } from './shared.js'
import { toolFailed } from './toolPanel.js'

/** After a long run, one headline before the details: what was done, in words, over a line that is green when all went well and red when something failed. Returns the height. */
export function runSummary(m, X, c, w) {
  const n = m.tools.length,
    bad = m.tools.filter(toolFailed).length,
    words = `${n} steps${bad ? `, ${bad} failed` : ', all worked'}`
  text(words, X + 4, c + 10, { size: 17, weight: 500, fam: MONO, color: '#f1efe9', nb: 1 })
  rect(X, c + 24, w, 2, bad ? '#e5534b' : '#3fb97a', { opacity: 0.85 })
  return 40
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
