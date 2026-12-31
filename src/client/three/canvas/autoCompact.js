// Auto-compact: when a chat has filled the model's window past a chosen share, its older part is summarised on its own once the answer ends,
// so a long chat keeps going. The share is set on the memory bar of the context message (compactControl.js), next to Compact now.
import { contextParts } from '../zodLive.js'
import { conv, dirty, msgsOf, st } from './appState.js'
import { LIVE, toast } from './chatActions.js'
import { compactDue, compactPercent } from './compactAt.js'
import { CX } from './mainLayout.js'
import { store } from './renderCore.js'
import { G } from './shared.js'

/** What the slider reads and sets: a percent, kept in this browser. Until it is moved, the older named choice (Auto, Early, Late, Off) still counts. */
export const compactAt = {
  get percent() {
    return compactPercent(store.get('autoCompactAt', null), store.get('autoCompact', 'Auto'))
  },
  set percent(v) {
    store.set('autoCompactAt', compactPercent(v))
  },
}

/** Summarise the chat's older messages now. */
export async function compactNow() {
  if (CX.busy) return
  if (!msgsOf(st.sel).length) return toast('Nothing to compact yet', null, 'info')
  CX.busy = true
  dirty()
  try {
    const j = await LIVE.compact(st.sel)
    toast(
      j.ok ? 'The older part of this chat was summarised' : j.reason || 'Could not compact this chat',
      null,
      j.ok ? 'success' : /^nothing to/i.test(j.reason || '') ? 'info' : 'danger',
    )
  } catch (_e) {
    toast('Zod could not reach its server', null, 'danger')
  }
  CX.busy = false
  dirty()
}

/** Called when an answer ends: compacts when the chat is past the chosen share of the window. */
function maybeAutoCompact() {
  if (!LIVE || CX.busy) return
  const msgs = msgsOf(st.sel)
  if (msgs.length < 6) return
  const c = contextParts(
    msgs,
    (CX.servers || []).filter((v) => v.status === 'connected'),
    CX.win,
    conv(st.sel)?.ctx || 0,
  )
  if (compactDue(compactAt.percent, c.used / c.win)) void compactNow()
}

Object.assign(G, { maybeAutoCompact })
