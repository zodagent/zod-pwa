// The page follows the daemon: when the daemon says something changed (the gate relays it as a `zod:daemon` event), the parts of the screen that show it are read again.
// A new MCP session, or a call in one, refreshes the chat list (the session is a chat, see browser-hub/daemon-sessions.js); the extension coming or going and a paused daemon
// redraw the plug. Nothing is kept here: it only asks the screen to read what the daemon has.
import { dirty, st } from './appState.js'
import { LIVE, toast } from './chatActions.js'
import { G } from './shared.js'

const CHATS_EVERY = 2500 // the chat list is read again at most this often while calls keep arriving

let timer = 0
let lastRead = 0
function readChatsSoon() {
  if (timer) return
  const wait = Math.max(300, CHATS_EVERY - (Date.now() - lastRead))
  timer = Number(
    setTimeout(() => {
      timer = 0
      lastRead = Date.now()
      if (!st.busy) void G.refreshChats?.() // a reply being written is not disturbed: the list is read again after it
    }, wait),
  )
}

addEventListener('zod:daemon', (e) => {
  const d = /** @type {CustomEvent} */ (e).detail || {}
  if (d.kind === 'sessions' || d.kind === 'activity') readChatsSoon()
  else if (d.kind === 'extension-down')
    toast('The browser extension disconnected. Zod cannot use your browser until it is back.')
  else if (d.kind === 'extension-up') toast('The browser extension is connected.')
  else if (d.kind === 'paused')
    toast(d.paused ? 'The daemon is paused: its tools are off.' : 'The daemon is back on: its tools are on.')
  if (d.kind && d.kind !== 'activity') dirty()
})

// the move of this browser's data into the daemon (browser-hub/daemon-backed.js): said once, in numbers that were checked
LIVE?.onEvent((e) => {
  if (e.kind !== 'daemon_sync') return
  if (e.ok === false)
    toast(
      `${e.failed.length} file${e.failed.length === 1 ? '' : 's'} could not be moved to the daemon yet. Nothing was deleted from this browser; it will try again.`,
    )
  else if (e.uploaded || e.imported)
    toast(
      `Moved ${e.uploaded} file${e.uploaded === 1 ? '' : 's'} from this browser to the daemon and checked each one. This browser keeps nothing now.${e.imported ? ` ${e.imported} newer on the daemon were kept as they were; this browser's copies are under imported/.` : ''}`,
    )
})
