// ── What the server parts share: the open window's line, the thread, and "the agent's tools changed" ───────────────────────────────────
// Routines (schedules/server.js) and Connectors (connectors/server.js) are called directly by whoever needs them. This file only holds what
// both need: which thread this is (the main thread at boot, each chat worker before its first run), a way to tell every open window
// something (a patch of the app's state), and a way to say that the agent's tool list changed.
import { isMainThread } from 'node:worker_threads'
import { setNotificationPush } from '../core/notifications.js'

export const thread = isMainThread ? 'main' : 'worker'

let hub = null
export const setHub = (h) => {
  hub = h
}
export const getHub = () => hub
const broadcast = (event) => hub?.broadcastChat?.({ type: 'chat', runId: null, event: { runId: null, ...event } })
/** Push a change of the app's own state (its routines, its settings) to every open window. */
export const patch = (p) => broadcast({ kind: 'state_patch', patch: p })

const listeners = new Set()
/** Who wants to know when the agent's tools change (it takes them in again). Returns the way to stop. */
export const onToolsChange = (fn) => {
  listeners.add(fn)
  return () => listeners.delete(fn)
}
export const toolsChanged = () => {
  for (const fn of listeners) {
    try {
      fn()
    } catch {
      /* one listener failing must not stop the others */
    }
  }
}

let started = false
/** Start the parts once in this thread (idempotent). */
export async function startParts() {
  if (started) return
  started = true
  setNotificationPush(patch)
  const { startConnectors } = await import('../connectors/server.js')
  startConnectors()
}
