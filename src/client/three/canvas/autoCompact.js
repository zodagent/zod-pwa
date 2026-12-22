// Auto-compact: when a chat has filled the model's window past a chosen share, its older part is summarised on its own once the answer ends,
// so a long chat keeps going. The choice (Auto, Early, Late, Off) is kept in this browser; Compact now is in the same menu.
import { contextParts } from '../zodLive.js'
import { conv, dirty, msgsOf, st } from './appState.js'
import { LIVE, toast } from './chatActions.js'
import { CX } from './mainLayout.js'
import { store } from './renderCore.js'
import { G } from './shared.js'

export const COMPACT_AT = { Auto: 0.8, Early: 0.6, Late: 0.9, Off: 0 }
export const compactChoice = () =>
  store.get('autoCompact', 'Auto') in COMPACT_AT ? store.get('autoCompact', 'Auto') : 'Auto'
export const setCompactChoice = (v) => {
  store.set('autoCompact', v)
  dirty()
}

/** Summarise the chat's older messages now. */
export async function compactNow() {
  if (CX.busy) return
  if (!msgsOf(st.sel).length) return toast('Nothing to compact yet')
  CX.busy = true
  dirty()
  try {
    const j = await LIVE.compact(st.sel)
    toast(
      j.ok ? 'The older part of this chat was summarised' : j.reason || 'Could not compact this chat',
      null,
      j.ok ? 'success' : 'danger',
    )
  } catch (_e) {
    toast('Zod could not reach its server', null, 'danger')
  }
  CX.busy = false
  dirty()
}

/** Called when an answer ends: compacts when the chat is past the chosen share of the window. */
function maybeAutoCompact() {
  const at = COMPACT_AT[compactChoice()]
  if (!LIVE || !at || CX.busy) return
  const msgs = msgsOf(st.sel)
  if (msgs.length < 6) return
  const c = contextParts(
    msgs,
    (CX.servers || []).filter((v) => v.status === 'connected'),
    CX.win,
    conv(st.sel)?.ctx || 0,
  )
  if (c.used / c.win >= at) void compactNow()
}

Object.assign(G, { maybeAutoCompact })
