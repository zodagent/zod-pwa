// Compacting a chat, as the window shows it. The daemon does the work (its decision model picks what the chat still needs and sets the rest aside) and also compacts a chat
// on its own when a reply ends past the chosen share; here is Compact now, the share itself, and what is said while it runs and when it is done.
import { kTokens } from '../zodLiveMap.js'
import { conv, dirty, msgsOf, st } from './appState.js'
import { LIVE, toast } from './chatActions.js'
import { compactPercent, freedLine, setAside } from './compactAt.js'
import { CX } from './mainLayout.js'
import { store } from './renderCore.js'
import { G, V } from './shared.js'

/** What the slider reads and sets: a setting (autoCompactAt), so the daemon keeps to it with no window open. Until it is moved, what this browser kept before counts. */
export const compactAt = {
  get percent() {
    return compactPercent(
      st.settings.autoCompactAt ?? store.get('autoCompactAt', null),
      store.get('autoCompact', 'Auto'),
    )
  },
  set percent(v) {
    st.settings.autoCompactAt = compactPercent(v)
    V.persist()
  },
}

// a share that was set when only this browser kept it is given to the daemon once
G.carryCompactAt = () => {
  const mine = compactAt.percent
  if (st.settings.autoCompactAt === undefined && mine !== compactPercent(null)) compactAt.percent = mine
}

// chatSay.js, reached through G: importing it here would load it before the app's data exists
const say = (kind, text) => G.say(text, '', true, kind)

/** It is over: what was set aside no longer counts, the meter has the new size, and the chat says what was freed. */
function finished(id, j) {
  CX.busy = null
  if (j.ok === false) {
    if (id === st.sel)
      say(/^(nothing|everything)/i.test(j.reason || '') ? 'info' : 'danger', j.reason || 'Could not compact this chat')
  } else if (typeof j.before !== 'number') {
    // a daemon from before 0.11.4 rewrites the chat and says nothing more: read it again
    delete st.msgs[id]
    void G.refreshChats?.()
    toast('The older part of this chat was summarised', null, 'success')
  } else {
    setAside(msgsOf(id), j.tail)
    const c = conv(id)
    if (c) c.ctx = j.after
    CX.freed = { id, tokens: j.freed, at: performance.now() }
    if (id === st.sel) say('success', freedLine(j, kTokens))
  }
  dirty()
}

/** Compact the open chat now. */
export async function compactNow() {
  if (CX.busy) return
  const id = st.sel
  if (!msgsOf(id).some((m) => !m.local)) return toast('Nothing to compact yet', null, 'info')
  CX.busy = { id, done: 0, total: 0 }
  say('info', 'Choosing what this chat still needs…')
  let j
  try {
    j = await LIVE.compact(id)
    if (j.ok === false && !j.reason) j.reason = j.error
  } catch (_e) {
    j = { ok: false, reason: 'Zod could not reach its daemon' }
  }
  finished(id, j)
}

/** The daemon's own word on a compaction (`kind: 'compact'`): how far it is, and the start and end of one it began on its own. */
G.compactEvent = (e) => {
  if (e.state === 'start' && e.auto) {
    CX.busy = { id: e.runId, done: 0, total: 0 }
    if (e.runId === st.sel) say('info', 'The memory is filling up: choosing what this chat still needs…')
  } else if (e.state === 'step' && CX.busy) Object.assign(CX.busy, { done: e.done, total: e.total })
  else if (e.auto && (e.state === 'done' || e.state === 'failed')) finished(e.runId, { ...e, ok: e.state === 'done' })
  dirty()
}

G.compactNow = compactNow // for the shortcut, the palette and the chat's menu
