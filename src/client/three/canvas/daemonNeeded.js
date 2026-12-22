// Features that need the Zod daemon (the person's Chrome, files, a terminal, routines that run while this page is closed, connectors) say so,
// with a button to the download page, until a daemon is paired. The state is asked of the hub once in a while.
import { dirty } from './appState.js'

export const DOWNLOAD_URL = 'https://www.zodagent.com/resources/download'
export const openDownload = () => window.open(DOWNLOAD_URL, '_blank', 'noopener')

const S = { paired: null, t: 0 }

/** Whether a daemon is paired: true, false, or null while it is not known yet. */
export function daemonPaired() {
  if (!S.t || performance.now() - S.t > 15000) {
    S.t = performance.now() || 1
    fetch('/api/daemon')
      .then((r) => r.json())
      .then((j) => {
        const was = S.paired
        S.paired = !!j.paired
        if (was !== S.paired) dirty()
      })
      .catch(() => {})
  }
  return S.paired
}

/** A hint-line item that sends the person to install the daemon; none when one is paired (or not known yet). */
export const installHint = (what = 'This') =>
  daemonPaired() === false
    ? [{ label: `${what} needs the Zod daemon on your computer. Install it`, on: true, fn: openDownload }]
    : []
