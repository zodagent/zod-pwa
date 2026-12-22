import { dirty, st } from './appState.js'
import { LIVE, liveHydrate, toast } from './chatActions.js'
import { backupRows } from './settingsBackup.js'
import { daemonRows } from './settingsDaemon.js'
import { V } from './shared.js'

/** Clear every chat (Settings > Danger): the server's files go, then the window is emptied. */
async function clearChatsLive() {
  try {
    const r = await LIVE.clearChats()
    if (r && r.ok === false) return toast(r.error || 'That did not work', null, 'danger')
    st.msgs = {}
    V.convs.length = 0
    st.sel = ''
    st.view = 'Home'
    toast('All chats cleared')
    setTimeout(liveHydrate, 300)
    dirty()
  } catch (_e) {
    toast('Zod could not reach its server', null, 'danger')
  }
}

// pages whose rows are read live (from the daemon or the app) every time they are drawn
const LIVE_PAGES = {
  backup: (sec) => ({
    ...sec,
    desc: 'Keep a copy of Zod in a folder on this computer, and bring it back.',
    rows: backupRows(),
  }),
  // the daemon's status and controls go before the last row (Set it up)
  browser: (sec) => ({ ...sec, rows: [...sec.rows.slice(0, -1), ...daemonRows(), ...sec.rows.slice(-1)] }),
}

export function liveSetSecs(secs) {
  return secs.map((sec) => {
    if (LIVE_PAGES[sec.id]) return LIVE_PAGES[sec.id](sec)
    if (sec.id === 'danger')
      return {
        ...sec,
        rows: sec.rows
          .filter((r) => r.l !== 'Reset everything')
          .map((r) =>
            r.l === 'Clear all messages'
              ? {
                  ...r,
                  d: 'Removes every chat from Zod. Routines and settings stay.',
                  label: 'Clear chats',
                  fn: clearChatsLive,
                }
              : r,
          ),
      }
    return sec
  })
}
