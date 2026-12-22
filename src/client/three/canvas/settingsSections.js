import { clearChatsLive } from './profilePage.js'
import { daemonRows } from './settingsDaemon.js'
import { liveNet, NET } from './settingsNetwork.js'

export function liveSetSecs(secs) {
  liveNet()
  return secs.map((sec) => {
    // the daemon's live status and controls go before the last row (Set it up)
    if (sec.id === 'browser')
      return { ...sec, rows: [...sec.rows.slice(0, -1), ...daemonRows(), ...sec.rows.slice(-1)] }
    if (sec.id === 'phone') {
      const n = NET.v,
        urls = n?.urls || []
      return {
        ...sec,
        desc: 'Open Zod from a phone or another computer on your network.',
        rows: [
          {
            t: 'info',
            l: urls.length ? 'Address' : 'Phone access is off',
            d: urls.length
              ? urls.join('   ')
              : 'Zod only answers on this computer. To reach it from a phone, start Zod with ZOD_WAN=1. There is no login on the local network, so only use it on a network you trust.',
          },
          {
            t: 'info',
            l: 'Status',
            d: n ? (n.on ? `On  ·  closes after ${n.idleMinutes} idle minutes` : 'Off') : 'Checking…',
          },
        ],
      }
    }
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
