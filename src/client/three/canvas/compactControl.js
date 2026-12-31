// Compacting, on the memory bar of the context message: a handle to drag along the bar for how full the memory may get before the chat is compacted on its own
// (the bar's right end is Off), and under the bar Compact now and what the handle is set to.

import { H_, st } from './appState.js'
import { compactAt, compactNow } from './autoCompact.js'
import { AT_MIN, AT_OFF } from './compactAt.js'
import { mw, rect, text } from './drawPrimitives.js'
import { hit } from './hitRegions.js'
import { CX } from './mainLayout.js'
import { DS } from './renderCore.js'
import { V } from './shared.js'

/** Draws it over a bar at (x, y) that is w wide and h high, whose width is the whole memory. Returns the height of the line under the bar. */
export function drawCompactOn(x, y, w, h) {
  const at = compactAt.percent,
    off = at >= AT_OFF,
    from = x + (w * AT_MIN) / 100, // the handle goes from here to the bar's right end
    hx = x + (w * at) / 100,
    lit = H_('cxat') || st.drag?.id === 'cxat',
    ink = lit ? '#ffffff' : off ? '#8c8a84' : DS.accent,
    ly = y + h + 18
  rect(hx - 3.5, y - 6, 7, h + 12, '#1d1c1b', { r: 3.5 }) // a gap round the handle, so it shows on any stripe
  rect(hx - 1.5, y - 5, 3, h + 10, ink, { r: 1.5 })
  hit(from - 10, y - 8, x + w - from + 20, h + 16, 'cxat', () => {}, {
    drag: 'slider',
    cur: 'ew-resize',
    slider: {
      x: from + V.OX,
      w: x + w - from,
      min: AT_MIN,
      max: AT_OFF,
      value: at,
      key: 'percent',
      obj: compactAt,
      step: 1,
    },
  })
  const now = CX.busy ? 'Compacting…' : 'Compact now',
    nw = mw(now, 12.5, 500) + 20,
    hv = H_('cxnow')
  rect(x, ly - 11, nw, 22, '#2a2a28', { r: 11 })
  text(now, x + 10, ly, { size: 12.5, weight: 500, color: CX.busy ? DS.accent : hv ? '#ffffff' : '#c3c1bb', nb: 1 })
  hit(x, ly - 13, nw, 26, 'cxnow', () => void compactNow())
  // the words stay under the handle, as far as the ends of the line let them
  const label = off ? 'Auto-compact off' : `Auto-compact at ${at}%`,
    lw = mw(label, 12.5, 500)
  text(label, Math.max(x + nw + 14, Math.min(x + w - lw, hx - lw / 2)), ly, {
    size: 12.5,
    weight: 500,
    color: ink,
    nb: 1,
  })
  return 36
}
