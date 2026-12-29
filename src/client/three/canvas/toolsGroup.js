// One group of calls in a reply (the calls made at one point between its words): a quiet line that opens to their panel. Folded by default;
// the "show the details" setting opens it.
import { dirty, H_, st } from './appState.js'
import { mw, text } from './drawPrimitives.js'
import { hit, icon } from './hitRegions.js'
import { V } from './shared.js'
import { groupModel } from './stepModels.js'
import { headlineOf, toolPanel } from './toolPanel.js'

/** A group of calls as one line (or their panel when open). `key` is where its open/shut is remembered, `idp` keys the rows inside. Returns the y below it. */
function toolsGroupLine(group, X, c, key, idp) {
  const open = st.toolOpen[key] != null ? !!st.toolOpen[key] : st.settings.openDetails === true,
    tl = headlineOf(group) // "Used 3 tools · 2.4 s", or the one thing it did in a sentence
  icon(open ? 'chevD' : 'chevR', X + 6, c + 2, 11, '#8c8a84', 1.6)
  const tag = groupModel(group) // the model that caused it, at the right, small and quiet
  if (tag) text(tag, X + V.TW - 4, c, { size: 11.5, color: '#77756f', align: 'r' })
  text(tl, X + 20, c, { size: 12.5, color: tl.includes(' failed') ? '#f0a9a4' : H_(key) ? '#d3d1cb' : '#8c8a84' })
  hit(X, c - 11, mw(tl, 12.5) + 30, 22, key, () => {
    st.toolOpen ||= {}
    st.toolOpen[key] = !open
    dirty()
  })
  c += 24
  if (open) c = toolPanel(group, X, V.TW, c + 6, idp) + 6
  return c
}

/** A group of calls in a reply that has many (a long working session): drawn as its panel only when the whole list is open, else nothing (one line sums them all).
 *  Otherwise it is one folded line that opens to its panel on a click. Returns the y below it. */
export function toolsGroupBlock(many, bigOpen, group, X, c, key, idp) {
  if (many) return bigOpen ? toolPanel(group, X, V.TW, c + 6, idp) + 6 : c
  return toolsGroupLine(group, X, c, key, idp)
}
