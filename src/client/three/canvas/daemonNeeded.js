// Features that need the Zod daemon (the person's Chrome, files, a terminal, routines that run while this page is closed, connectors) say so,
// with a button to the download page, until a daemon is paired. The state is asked of the hub once in a while.
import { dirty } from './appState.js'
import { RELAYS_API } from './relayWords.js'
import { G } from './shared.js'

const DOWNLOAD_URL = 'https://www.zodagent.com/resources/download'
export const openDownload = () => window.open(DOWNLOAD_URL, '_blank', 'noopener')

const S = { paired: null, ext: null, api: 0, t: 0 }

/** Whether a daemon is paired: true, false, or null while it is not known yet. */
function daemonPaired() {
  if (!S.t || performance.now() - S.t > 15000) {
    S.t = performance.now() || 1
    fetch('/api/daemon')
      .then((r) => r.json())
      .then((j) => {
        const was = `${S.paired}${S.ext}`
        S.paired = !!j.paired
        S.ext = j.paired ? !!j.extension?.connected : null
        const had = relaysOn()
        S.api = j.paired ? Number(j.apiLevel) || 0 : 0
        if (relaysOn() && !had) void G.readRelays?.()
        if (was !== `${S.paired}${S.ext}` || had !== relaysOn()) dirty()
      })
      .catch(() => {})
  }
  return S.paired
}

/** Whether the daemon has relays. When it does, one Relays page stands where Routines and Connectors were. */
export const relaysOn = () => {
  daemonPaired()
  return S.api >= RELAYS_API
}
/** The word for it: `a` when the daemon has relays, `b` (routines, connectors) when it is older. */
export const relayWord = (a, b) => (relaysOn() ? a : b)

/** A hint-line item that sends the person to install the daemon; none when one is paired (or not known yet). */
export const installHint = (what = 'This') =>
  daemonPaired() === false
    ? [{ label: `${what}: install the Zod daemon on your computer first`, on: true, fn: openDownload }]
    : []

/** A hint-line item for what needs the Chrome extension: shown when a daemon is paired but Chrome is not connected to it. */
export const extensionHint = (what = 'This') => {
  daemonPaired()
  return S.paired && S.ext === false
    ? [{ label: `${what}: install the Zod Chrome extension first`, on: true, fn: openDownload }]
    : []
}
