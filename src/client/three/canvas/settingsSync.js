// What the server last had for the settings (`sync.at`, a JSON text), and how its settings come into the window: everything it says, except what the
// person changed here and has not saved yet. That stays theirs and is still sent, so a setting changed while the server pushes or the files are
// read again is never lost.
import { displayFromServer, serverSettings } from '../zodLive.js'
import { st } from './appState.js'
import { store } from './renderCore.js'
import { G } from './shared.js'

export const sync = { at: null }

// The model key is kept in this browser as well as on the computer, so a data folder that lost it (a fresh install) gets it back: it is sent again.
function restoreKey() {
  const kept = store.get('llmKey', '')
  if (kept && !st.settings.llmApiKey) {
    st.settings.llmApiKey = kept
    G.liveSyncSettings?.() // the server gets it again, after the usual short wait
  }
}

export function takeServerSettings(patch) {
  // a folder is open: it is its own vault. A change to its settings (the agent's) shows; a change to the main ones is kept for when it is left
  if (patch.folderSettings) return void G.projTakeFolder?.(patch.folderSettings)
  const server = patch.settings
  if (G.projTakeMain?.(server)) return
  const base = sync.at ? JSON.parse(sync.at) : {}
  const mine = serverSettings(st.settings)
  const keep = Object.keys(base).filter((k) => JSON.stringify(mine[k]) !== JSON.stringify(base[k]))
  const known = Object.fromEntries(Object.entries(serverSettings(server)).filter(([k]) => !keep.includes(k)))
  Object.assign(st.settings, known, displayFromServer(known))
  const now = serverSettings(st.settings)
  for (const k of keep) now[k] = base[k]
  sync.at = JSON.stringify(now)
  restoreKey()
}
