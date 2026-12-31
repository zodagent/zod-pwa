// Choosing the folder Zod works in, with the computer's own folder window. The palette, Ctrl Shift O, /folder, the sidebar pill and the composer's bar land here.
// A web page's own directory picker never says where the folder is, and the daemon needs its path, so the daemon opens the window (POST /api/workspace/pick).
import { dirty, folderNow, projAdd, projHere, st } from './appState.js'
import { LIVE } from './chatActions.js'
import { note } from './chatSay.js'
import { lastFolder } from './composerPicks.js'
import { pickOutcome } from './folderPick.js'
import { G } from './shared.js'

let open = false // the window is up: another press does not ask for a second one

export async function openFolderPicker() {
  if (open) return note('info', 'The folder window is already open. Look for it behind your other windows.')
  open = true
  try {
    const status = LIVE ? await fetch('/api/daemon').then((r) => r.json()) : null
    const answer = status?.paired && !status.remote ? await LIVE.pickFolder(folderNow()) : null
    const got = pickOutcome(status, answer)
    if (got.path) projAdd(got.path)
    else if (got.error) note('danger', got.error)
  } catch {
    note('danger', 'I could not reach the Zod daemon to open the folder window. Is it running?')
  } finally {
    open = false
    dirty()
  }
}
G.openFolderPicker = openFolderPicker

/** Work in no folder: the open chat leaves its folder, the folder's other chats stay where they are. `quiet`: the switch shows it, so nothing is said. */
export function useNoFolder(quiet) {
  st.lastFolder = folderNow() || st.lastFolder
  projHere(null)
  if (quiet !== true) note('success', 'I am working with no folder now.')
}

/** The folder side of the switch in the composer's bar: back to the last folder, or the folder window when there is none or one is in use already. */
export function useFolder() {
  if (folderNow() || !lastFolder()) return openFolderPicker()
  projAdd(lastFolder(), true)
}
