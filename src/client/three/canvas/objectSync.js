// How the object's changes reach the canvas, and how the canvas tells the object where it is (the settings half is in chatActions.js).
import { conv, dirty, st } from './appState.js'
import { LIVE, liveHydrate, serverChatIds } from './chatActions.js'
import { G, V } from './shared.js'

// the chats the object holds: a rename or a delete made by Zod (or another window) shows here; one made here goes there
function applyServerChats(list) {
  const ids = new Set((list || []).map((c) => c.id))
  let unknown = false
  for (const c of list || []) {
    const mine = V.convs.find((x) => x.id === c.id)
    if (mine) mine.title = c.title
    else unknown = true
  }
  V.convs = V.convs.filter((c) => !(serverChatIds.has(c.id) && !ids.has(c.id)))
  serverChatIds.clear()
  for (const id of ids) serverChatIds.add(id)
  if (!conv(st.sel)) st.sel = V.convs[0]?.id || ''
  V.persist()
  dirty()
  if (unknown && !st.busy) void liveHydrate()
}

// the right panel's tabs 2 to 4 are the places Settings, Wallpaper and Keyboard shortcuts (the details and the bell are not)
const panelName = () => (st.right ? { 2: 'Settings', 3: 'Wallpaper', 4: 'Keyboard shortcuts' }[st.tab] || '' : '')

// the window tells the object where it is, so Zod can be aware of it (zod_self)
let reported = ''
/** @type {ReturnType<typeof setTimeout> | 0} */
let reportT = 0
function reportUi() {
  if (!LIVE) return
  const state = {
    // the window says where it is: the open side panel counts as the place
    view: panelName() || (st.modal?.type === 'page' ? st.modal.view : st.modal?.type === 'search' ? 'Search' : st.view),
    chat: st.sel,
    theme: st.settings.theme || 'auto',
  }
  const key = JSON.stringify(state)
  if (key === reported) return
  reported = key
  clearTimeout(reportT)
  reportT = setTimeout(() => LIVE.reportUi(state).catch(() => {}), 300)
}

Object.assign(G, { applyServerChats, reportUi })
