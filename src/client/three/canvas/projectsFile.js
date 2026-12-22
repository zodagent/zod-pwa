// The projects (folders you work in, and which chat belongs to which) are a file: workspace/projects.json, so any program can read them and they
// survive a new browser. The window loads it when it hydrates and writes it back when it changes (V.persist calls G.liveSyncProjects).
import { st } from './appState.js'
import { G } from './shared.js'

let synced = null // what the file holds, as last read or written; null before the first load
let wroteAt = 0 // when this window last wrote the file: the change it causes is its own, not an outside one

/** `file` is the parsed workspace/projects.json, or null when there is none yet (this browser's own list is then written to it). */
export function loadProjects(file) {
  G.localFromSettings?.() // the settings are read by now: "Use without an account" is kept in them too (a new address starts with an empty browser store)
  // the window may hold a change the file does not have yet (a folder just added): reading the file now would throw it away, so it stays and is written next
  if (
    file &&
    synced !== null &&
    synced !== '' &&
    JSON.stringify({ projects: st.projects, projOf: st.projOf }) !== synced
  )
    return
  if (file) {
    st.projects = file.projects
    st.projOf = file.projOf
    synced = JSON.stringify({ projects: st.projects, projOf: st.projOf })
  } else synced = ''
}

function syncProjects() {
  if (!G.LIVE || synced === null) return
  const text = JSON.stringify({ projects: st.projects, projOf: st.projOf })
  if (text === synced) return
  synced = text
  wroteAt = performance.now()
  G.LIVE.files
    .write('workspace/projects.json', `${JSON.stringify({ projects: st.projects, projOf: st.projOf }, null, 2)}\n`)
    .catch(() => {})
}

Object.assign(G, { liveSyncProjects: syncProjects, ownWrite: () => performance.now() - wroteAt < 2000 })
