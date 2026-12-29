// Small drawing helpers the opened blocks of a step share: a fold line, a "Show more" link, a copy button. Each is 24 px tall (SP.fold) and takes its top-left corner.
import { dirty, H_, st } from './appState.js'
import { COPIED_GREEN, justCopied } from './copyFeedback.js'
import { mw, text } from './drawPrimitives.js'
import { hit, icon } from './hitRegions.js'
import { SP } from './rhythm.js'
import { G } from './shared.js'

export const INK = {
  muted: '#8c8a84',
  soft: '#a3a19b',
  body: '#cfcdc7',
  quiet: '#6f6d68',
  red: '#f0a9a4',
  green: '#6fa886',
  link: '#7aa7ff',
  box: '#171716',
  boxBad: '#211b1a',
  add: '#bfeacb',
  del: '#f0c4c0',
  addBg: '#16291d',
  delBg: '#2e1b1b',
}

/** A fold line: a small chevron and a muted word, opens on a press (`st.toolOpen[key]` holds open or shut). */
export function foldLine(label, key, id, x, y) {
  const open = !!st.toolOpen[key],
    hv = H_(id),
    cy = y + SP.fold / 2
  icon(open ? 'chevD' : 'chevR', x + 5, cy, 10, hv ? '#d3d1cb' : INK.muted, 1.6)
  text(label, x + 18, cy, { size: 12.5, color: hv ? '#d3d1cb' : INK.muted })
  hit(x, y, mw(label, 12.5) + 34, SP.fold, id, () => {
    st.toolOpen[key] = !open
    dirty()
  })
}

/** "Show more" / "Show less" in the link colour, toggling `st.toolOpen[key]`. */
export function moreLink(label, key, id, x, y) {
  const on = !!st.toolOpen[key],
    cy = y + SP.fold / 2
  text(label, x, cy, { size: 12.5, weight: 600, color: H_(id) ? '#a9c7ff' : INK.link })
  icon(on ? 'chevU' : 'chevD', x + mw(label, 12.5, 600) + 12, cy, 10, INK.link, 1.6)
  hit(x - 6, y, mw(label, 12.5, 600) + 36, SP.fold, id, () => {
    st.toolOpen[key] = !on
    dirty()
  })
}

/** A copy icon (a check for a moment after) centred at (cx, cy). */
export function copyButton(what, id, cx, cy) {
  const did = justCopied(id)
  icon(did ? 'check' : 'copy', cx, cy, 12, did ? COPIED_GREEN : H_(id) ? '#f1efe9' : INK.quiet, did ? 1.8 : 1.5)
  hit(cx - 14, cy - 12, 28, 24, id, () => G.copyText(String(what)))
}
