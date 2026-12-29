// The headline of a long run, before its details.

import { dirty, H_, st } from './appState.js'
import { sourcesOf } from './decisionParse.js'
import { LABEL, srcInk } from './decisionRow.js'
import { mw, text } from './drawPrimitives.js'
import { hit, icon } from './hitRegions.js'
import { MONO } from './renderCore.js'
import { G } from './shared.js'
import { fmtDur, toolFailed } from './toolPanel.js'

const ROW = 20 // the height of one row in the who-did-what list

/**
 * After a long run: one quiet line, "Who did what", that opens to who did the work (the decision model, the chat model, the small network on this device, the tools): the source's
 * name in its hue, its model in grey, and on the right how many steps and how long. Folded until pressed. Returns the height.
 */
export function runSummary(m, X, c, w) {
  const key = `${st.sel}|who|${m.mid || m.ts}`,
    open = !!st.toolOpen[key],
    id = `who${m.mid || m.ts}`,
    hv = H_(id),
    label = 'Who did what'
  icon(open ? 'chevD' : 'chevR', X + 6, c + 2, 11, hv ? '#d3d1cb' : '#8c8a84', 1.6)
  text(label, X + 20, c, { size: 12.5, color: hv ? '#d3d1cb' : '#8c8a84' })
  hit(X, c - 11, mw(label, 12.5) + 30, 22, id, () => {
    st.toolOpen[key] = !open
    dirty()
  })
  if (!open) return 24
  const left = X + 20,
    right = X + w - 4,
    srcs = sourcesOf(m.tools),
    nameW = Math.max(0, ...srcs.map((q) => mw(LABEL[q.src], 12, 600))) + 18
  srcs.forEach(({ src, n, ms, model }, i) => {
    const y = c + 24 + i * ROW,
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
  return 30 + srcs.length * ROW
}

/** How a reply stands, at the right of its header: a spinner while it works, the word "failed" when a step failed, and nothing when all went well.
 *  Returns the room it took, so the model's name can sit next to it. */
export function replyStatus(m, right, y) {
  if (m.thinking || (m.streaming && st.busy)) {
    text(G.brl('wave'), right - 6, y, { size: 13, fam: MONO, color: '#e8b84a', align: 'c', nb: 1 })
    return 22
  }
  if (!(m.tools || []).some(toolFailed)) return 0
  text('failed', right, y, { size: 11.5, color: '#e5857d', align: 'r' })
  return mw('failed', 11.5) + 12
}
