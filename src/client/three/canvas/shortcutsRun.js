import { shortcutsText } from '../../../shared/shortcuts.js'
import { dirty, st } from './appState.js'
import { LIVE, startChat, toast } from './chatActions.js'
import { goHome, openWall } from './homePage.js'
import { goPage } from './pageWidgets.js'
import { send } from './sendAndReply.js'
import { openSearch } from './settingsPage.js'
import { G } from './shared.js'
import { startWith } from './sideLists.js'
import { openSettings } from './sidePanels.js'

/** Run a shortcut that was added (shared/shortcuts.js says what an action is). */
export function runShortcut(s) {
  const a = s.action || {}
  if (a.type === 'prompt') {
    if (a.send) {
      startChat()
      send(a.text)
    } else startWith(a.text)
  } else if (a.type === 'routine') {
    toast(`Running ${s.label}`)
    LIVE?.routineOp('run', a.id).then(
      (r) => r?.error && toast(String(r.error), null, 'danger'),
      () => toast('Zod could not reach its server', null, 'danger'),
    )
  } else if (a.type === 'open') {
    if (a.page === 'Home') goHome()
    else if (a.page === 'Search') openSearch()
    else if (a.page === 'Settings') openSettings()
    else if (a.page === 'Wallpaper') openWall()
    else if (a.page === 'Shortcuts') G.openShortcuts()
    else goPage(a.page)
  }
  dirty()
}

/** Take one away: the list here and the file (workspace/shortcuts.json) both. */
export function removeShortcut(id) {
  st.shortcuts = (st.shortcuts || []).filter((s) => s.id !== id)
  LIVE?.files
    ?.write('workspace/shortcuts.json', shortcutsText(st.shortcuts))
    .catch(() => toast('Could not save that', null, 'danger'))
  dirty()
}
