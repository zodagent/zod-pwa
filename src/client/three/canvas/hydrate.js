// After the chats are read again (a refresh, a reconnect): what the open chat needs to look right while the agent is still working.
import { RUNNING, st } from './appState.js'
import { layout } from './uiControls.js'

/** The messages after a reload of the chats: a chat being answered keeps the messages this window holds (when it has them), its last reply
 *  goes on being written as the server's events arrive, and the chat that is shown opens with its Details panel as it does when selected. */
export function hydrateLive(msgs, liveOpen) {
  for (const id of RUNNING) {
    if (st.msgs[id]?.length) msgs[id] = st.msgs[id] // a reply arriving here, not the file's older copy
    const last = [...(msgs[id] || [])].reverse().find((m) => m.r === 'a')
    if (last) {
      last.streaming = true
      delete last.shown // shown whole: every new piece appears at once
      liveOpen.set(id, last)
    }
  }
  if (st.view === 'chat' && st.sel) {
    layout() // whether the panel docks depends on the window's width
    if (st.rpDock) {
      st.right = true
      st.rpMini = false
      st.tab = 0
    }
  }
  return msgs
}
