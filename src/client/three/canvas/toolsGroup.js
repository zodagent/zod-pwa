// One group of calls in a reply (the calls made at one point between its words): one call (or only decisions) is its own step line; several are a quiet headline that opens to their steps.
// Folded by default; the "show the details" setting opens it. Every gap is a multiple of 4 (rhythm.js).
import { dirty, st } from './appState.js'
import { mw, text } from './drawPrimitives.js'
import { hit, icon } from './hitRegions.js'
import { SP } from './rhythm.js'
import { V } from './shared.js'
import { groupModel } from './stepModels.js'
import { liveMark, toolPanel, toolRunning, toolsLive } from './toolPanel.js'
import { headline } from './toolRunLine.js'
import { stopButton, stoppable } from './toolStop.js'
import { callCount } from './toolWords.js'

// `c` is the middle of a line of text; the lists are drawn from their top, so a line is 12 px either side of its middle (half of SP.fold)
const TOP = SP.fold / 2

/** A group of calls as one line (or their steps when open). `key` is where its open/shut is remembered, `idp` keys the rows inside. Returns where the next line's middle is. */
function toolsGroupLine(group, X, c, key, idp) {
  // one call, or only decisions ("Decided how to answer"), is its own line in the card: a headline over it would say the same sentence twice
  // (its card starts a unit lower, so it does not touch the line above it)
  if (callCount(group) <= 1 && !toolsLive(group))
    return toolPanel(group, X, V.TW, c - SP.step / 2 + SP.unit, idp) + TOP + SP.unit
  const live = toolsLive(group), // while it works the card is open and the line says what is being done, with a clock
    open = st.toolOpen[key] != null ? !!st.toolOpen[key] : live || st.settings.openDetails === true
  if (live) liveMark(X + 6, c)
  else icon(open ? 'chevD' : 'chevR', X + 6, c + 2, 11, '#8c8a84', 1.6)
  const tag = groupModel(group) // the model that caused it, at the right, small and quiet
  if (tag) text(tag, X + V.TW - 4, c, { size: 11.5, color: '#77756f', align: 'r' })
  // folded, what still runs under it (a background process too) can be stopped from the line; open, each row has its own button
  const stops = open ? [] : stoppable(group, toolRunning)
  const room = V.TW - 20 - (tag ? mw(tag, 11.5) + 20 : 4) - (stops.length ? 40 : 0),
    wide = headline(group, X + 20, c, room, key) // "Used 3 tools · 2.4 s", or the one thing it did in a sentence
  hit(X, c - TOP, wide + 30, SP.fold, key, () => {
    st.toolOpen ||= {}
    st.toolOpen[key] = !open
    dirty()
  })
  if (stops.length) stopButton(stops, X + 20 + wide + 24, c, `${key}s`)
  c += SP.fold
  if (open) c = toolPanel(group, X, V.TW, c - TOP, idp) + TOP + SP.unit
  return c
}

/** A group of calls in a reply that has many (a long working session): drawn as its steps only when the whole list is open, else nothing (one line sums them all).
 *  Otherwise it is one folded line that opens to its steps on a click. Returns where the next line's middle is. */
export function toolsGroupBlock(many, bigOpen, group, X, c, key, idp) {
  if (many) return bigOpen ? toolPanel(group, X, V.TW, c - TOP, idp) + TOP + SP.unit : c
  return toolsGroupLine(group, X, c, key, idp)
}
